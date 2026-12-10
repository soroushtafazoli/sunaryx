using System.Globalization;
using Sunaryx.Application.Abstractions;
using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;
using Microsoft.Extensions.Options;

namespace Sunaryx.Infrastructure.DataSources.Solarman;

/// <summary>
/// <see cref="IInverterDataSource"/> for the Solarman cloud (OpenAPI). Call cost, for the quota (ADR 0004):
/// live = 2 calls (station realTime + inverter currentData), frames = 1, daily = 1 per 30 days, monthly = 1,
/// devices = 1 + one per device, alarms = 1 per 50 alarms. The station and inverter ids are looked up once and cached.
/// Gaps stay gaps: frames are returned as recorded, a day without a record is <see cref="EnergyDay.Missing"/>, and
/// when the logger is offline the live snapshot is the last upload (its timestamp tells how old it is).
/// </summary>
internal sealed class SolarmanDataSource : IInverterDataSource, IDisposable
{
    private const int MaxDaysPerHistoryCall = 30;
    private const int AlertPageSize = 50;
    private const int MaxAlertPages = 20;

    private readonly SolarmanApiClient _api;
    private readonly SolarmanOptions _options;
    private readonly Plant _plant;
    private readonly TimeProvider _time;
    private readonly SemaphoreSlim _idsLock = new(1, 1);
    private string? _stationId;
    private string? _inverterSn;

    public SolarmanDataSource(SolarmanApiClient api, IOptions<SolarmanOptions> options, Plant plant, TimeProvider time)
    {
        ArgumentNullException.ThrowIfNull(options);
        _api = api;
        _options = options.Value;
        _plant = plant;
        _time = time;
    }

    public void Dispose() => _idsLock.Dispose();

    public string Name => "solarman-cloud";

    /// <summary>No <see cref="DataSourceCapabilities.StringData"/>: PV1/PV2 power is only in the live snapshot, not in frames or daily energy.</summary>
    public DataSourceCapabilities Capabilities =>
        DataSourceCapabilities.DailyEnergy | DataSourceCapabilities.MonthlyEnergy | DataSourceCapabilities.Devices | DataSourceCapabilities.Alarms;

    public async Task<LiveSnapshot?> GetLiveAsync(CancellationToken cancellationToken = default)
    {
        var (stationId, inverterSn) = await ResolveIdsAsync(cancellationToken).ConfigureAwait(false);
        var station = await _api.GetRealTimeAsync(stationId, cancellationToken).ConfigureAwait(false);
        var inverter = await _api.GetCurrentDataAsync(inverterSn, cancellationToken).ConfigureAwait(false);
        return SolarmanMapper.ToLive(station, inverter);
    }

    public async Task<IReadOnlyList<PowerFrame>> GetFramesAsync(DateOnly date, CancellationToken cancellationToken = default)
    {
        var (stationId, _) = await ResolveIdsAsync(cancellationToken).ConfigureAwait(false);
        var day = Iso(date);
        var response = await _api.GetStationHistoryAsync(stationId, 1, day, day, cancellationToken).ConfigureAwait(false);
        var (start, end) = _plant.DayBounds(date);
        return SolarmanMapper.ToFrames(response.StationDataItems).Where(f => f.Timestamp >= start && f.Timestamp < end).ToList();
    }

    public async Task<IReadOnlyList<EnergyDay>> GetDailyEnergyAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken = default)
    {
        var today = Today();
        to = to > today ? today : to;
        if (from > to)
        {
            return [];
        }

        var (stationId, _) = await ResolveIdsAsync(cancellationToken).ConfigureAwait(false);
        var days = new List<EnergyDay>();
        for (var start = from; start <= to; start = start.AddDays(MaxDaysPerHistoryCall))
        {
            var end = start.AddDays(MaxDaysPerHistoryCall - 1) < to ? start.AddDays(MaxDaysPerHistoryCall - 1) : to;
            var response = await _api.GetStationHistoryAsync(stationId, 2, Iso(start), Iso(end), cancellationToken).ConfigureAwait(false);
            days.AddRange(SolarmanMapper.ToDays(response.StationDataItems, start, end));
        }

        return days;
    }

    public async Task<IReadOnlyList<EnergyMonth>> GetMonthlyEnergyAsync(int year, CancellationToken cancellationToken = default)
    {
        var today = Today();
        if (year > today.Year)
        {
            return [];
        }

        var (stationId, _) = await ResolveIdsAsync(cancellationToken).ConfigureAwait(false);
        var lastMonth = year == today.Year ? today.Month : 12;
        var response = await _api.GetStationHistoryAsync(
            stationId, 3, $"{year:D4}-01", $"{year:D4}-{lastMonth:D2}", cancellationToken).ConfigureAwait(false);
        return SolarmanMapper.ToMonths(response.StationDataItems, year, today);
    }

    public async Task<IReadOnlyList<Device>> GetDevicesAsync(CancellationToken cancellationToken = default)
    {
        var (stationId, _) = await ResolveIdsAsync(cancellationToken).ConfigureAwait(false);
        var list = await _api.ListDevicesAsync(stationId, cancellationToken).ConfigureAwait(false);
        var devices = new List<Device>();
        foreach (var item in list.DeviceListItems ?? [])
        {
            if (string.IsNullOrEmpty(item.DeviceSn))
            {
                continue;
            }

            // model / firmware / signal only exist in the live data points
            var current = await _api.GetCurrentDataAsync(item.DeviceSn, cancellationToken).ConfigureAwait(false);
            devices.Add(SolarmanMapper.ToDevice(item, current));
        }

        return devices;
    }

    public async Task<IReadOnlyList<Alarm>> GetAlarmsAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default)
    {
        var (stationId, _) = await ResolveIdsAsync(cancellationToken).ConfigureAwait(false);
        var startDay = Iso(_plant.LocalDate(from));
        var endDay = Iso(_plant.LocalDate(to));
        var items = new List<AlertItem>();
        for (var page = 1; page <= MaxAlertPages; page++)
        {
            var response = await _api.GetAlertsAsync(stationId, startDay, endDay, page, AlertPageSize, cancellationToken).ConfigureAwait(false);
            var batch = response.StationAlertItems ?? [];
            items.AddRange(batch);
            if (batch.Count < AlertPageSize)
            {
                break;
            }
        }

        return SolarmanMapper.ToAlarms(items).Where(a => a.StartedAt >= from && a.StartedAt < to).ToList();
    }

    private DateOnly Today() => _plant.LocalDate(_time.GetUtcNow());

    private static string Iso(DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private async Task<(string StationId, string InverterSn)> ResolveIdsAsync(CancellationToken ct)
    {
        if (_stationId is { } s && _inverterSn is { } i)
        {
            return (s, i);
        }

        await _idsLock.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var stationId = _stationId;
            if (stationId is null)
            {
                stationId = _options.StationId;
                if (string.IsNullOrWhiteSpace(stationId))
                {
                    var stations = await _api.ListStationsAsync(ct).ConfigureAwait(false);
                    stationId = stations.StationList?.FirstOrDefault(x => !string.IsNullOrEmpty(x.Id))?.Id
                        ?? throw new SolarmanApiException("The Solarman account has no stations.");
                }

                _stationId = stationId;
            }

            var inverterSn = _inverterSn;
            if (inverterSn is null)
            {
                inverterSn = _options.InverterSn;
                if (string.IsNullOrWhiteSpace(inverterSn))
                {
                    var devices = await _api.ListDevicesAsync(stationId, ct).ConfigureAwait(false);
                    inverterSn = devices.DeviceListItems
                        ?.FirstOrDefault(d => string.Equals(d.DeviceType, "INVERTER", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrEmpty(d.DeviceSn))
                        ?.DeviceSn
                        ?? throw new SolarmanApiException("The Solarman station has no inverter.");
                }

                _inverterSn = inverterSn;
            }

            return (stationId, inverterSn);
        }
        finally
        {
            _idsLock.Release();
        }
    }
}
