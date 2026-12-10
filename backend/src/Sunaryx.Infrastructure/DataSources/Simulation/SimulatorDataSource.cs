using System.Collections.Concurrent;
using Sunaryx.Application.Abstractions;
using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;
using Microsoft.Extensions.Options;

namespace Sunaryx.Infrastructure.DataSources.Simulation;

/// <summary>
/// Deterministic backend test and development source with five-minute frames, periodic telemetry gaps,
/// missing daily records and accumulating energy counters.
/// </summary>
public sealed class SimulatorDataSource : IInverterDataSource
{
    private const int FrameMinutes = 5;
    private const int MaxCachedDays = 800;
    private readonly Plant _plant;
    private readonly SimulatorOptions _options;
    private readonly TimeProvider _time;
    private readonly ConcurrentDictionary<DateOnly, SimulatedDay> _days = new();

    public SimulatorDataSource(Plant plant, IOptions<SimulatorOptions> options, TimeProvider time)
    {
        ArgumentNullException.ThrowIfNull(options);
        _plant = plant;
        _options = options.Value;
        _time = time;
    }

    public string Name => "simulator";

    public DataSourceCapabilities Capabilities =>
        DataSourceCapabilities.StringData | DataSourceCapabilities.DailyEnergy | DataSourceCapabilities.MonthlyEnergy
        | DataSourceCapabilities.Devices | DataSourceCapabilities.Alarms;

    public Task<LiveSnapshot?> GetLiveAsync(CancellationToken cancellationToken = default)
    {
        var (today, minute) = Now();
        var day = Day(today);
        // during a logger gap the cloud keeps serving the last upload
        if (day.Scenario.Gap is { } gap && gap.Contains(minute / 60.0))
        {
            minute = Math.Max(0, (int)Math.Round(gap.Start * 60) - 1);
        }

        var s = day.Minutes[minute];
        var h = minute / 60.0;
        var snapshot = new LiveSnapshot(
            Frame(today, minute, s),
            day.Totals[minute].ToTotals(),
            BatteryTemperatureC: _plant.Battery is null ? null : Math.Round(19 + 1.5 * Math.Sin(h * 0.5) + 0.8 * Math.Abs(s.BatteryKw), 1),
            InverterTemperatureC: Math.Round(28 + 14 * s.PvKw / _plant.InverterRatedPowerKw, 1),
            GridVoltageV: s.Outage ? null : Math.Round(229 + 3 * Math.Sin(h * 2.3) + 1.2 * Math.Sin(h * 11.7), 1),
            GridFrequencyHz: s.Outage ? null : Math.Round(49.95 + 0.04 * Math.Sin(h * 7.1), 2));
        return Task.FromResult<LiveSnapshot?>(snapshot);
    }

    public Task<IReadOnlyList<PowerFrame>> GetFramesAsync(DateOnly date, CancellationToken cancellationToken = default)
    {
        var (today, nowMinute) = Now();
        if (date > today || !InHistory(date, today))
        {
            return Task.FromResult<IReadOnlyList<PowerFrame>>([]);
        }

        var day = Day(date);
        if (date < today && day.Scenario.IsMissingDay)
        {
            return Task.FromResult<IReadOnlyList<PowerFrame>>([]);
        }

        var last = date == today ? nowMinute : DayModel.MinutesPerDay - 1;
        var frames = new List<PowerFrame>(DayModel.MinutesPerDay / FrameMinutes);
        for (var m = 0; m <= last; m += FrameMinutes)
        {
            if (day.Scenario.Gap is not { } gap || !gap.Contains(m / 60.0))
            {
                frames.Add(Frame(date, m, day.Minutes[m]));
            }
        }

        return Task.FromResult<IReadOnlyList<PowerFrame>>(frames);
    }

    public Task<IReadOnlyList<EnergyDay>> GetDailyEnergyAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken = default) =>
        Task.FromResult<IReadOnlyList<EnergyDay>>(DailyEnergy(from, to));

    public Task<IReadOnlyList<EnergyMonth>> GetMonthlyEnergyAsync(int year, CancellationToken cancellationToken = default) =>
        Task.FromResult(EnergyMonth.FromDays(DailyEnergy(new DateOnly(year, 1, 1), new DateOnly(year, 12, 31))));

    public Task<IReadOnlyList<Device>> GetDevicesAsync(CancellationToken cancellationToken = default)
    {
        var (today, minute) = Now();
        var day = Day(today);
        var loggerOffline = day.Scenario.Gap is { } gap && gap.Contains(minute / 60.0);
        var lastUpload = loggerOffline ? _plant.AtLocal(today, TimeSpan.FromHours(day.Scenario.Gap!.Value.Start)) : _plant.AtLocal(today, TimeSpan.FromMinutes(minute));
        var signal = 48 + new Random(unchecked(_options.Seed + today.DayNumber)).Next(0, 12);

        IReadOnlyList<Device> devices =
        [
            new Device("sim-inverter", DeviceKind.Inverter, $"Simulated hybrid inverter {_plant.InverterRatedPowerKw:0.#} kW", "SIM-1.0.0",
                loggerOffline ? DeviceStatus.Offline : DeviceStatus.Online, lastUpload, null),
            new Device("sim-logger", DeviceKind.Collector, "Simulated Wi-Fi logger", "SIM-LOGGER-1.0",
                loggerOffline ? DeviceStatus.Offline : DeviceStatus.Online, lastUpload, loggerOffline ? null : signal),
        ];
        return Task.FromResult(devices);
    }

    public Task<IReadOnlyList<Alarm>> GetAlarmsAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default)
    {
        var now = _time.GetUtcNow();
        var (today, _) = Now();
        var alarms = new List<Alarm>();
        var first = _plant.LocalDate(from);
        var last = _plant.LocalDate(to) > today ? today : _plant.LocalDate(to);
        for (var date = Max(first, Earliest(today)); date <= last; date = date.AddDays(1))
        {
            var sc = Day(date).Scenario;
            if (sc.Outage is { } o)
            {
                Add("GRID_LOST", "Grid outage — house on battery backup", AlarmSeverity.Info, "sim-inverter", date, o);
            }

            if (sc.Gap is { } g)
            {
                Add("LOGGER_OFFLINE", "Logger offline — no data uploaded", AlarmSeverity.Warning, "sim-logger", date, g);
            }
        }

        return Task.FromResult<IReadOnlyList<Alarm>>(alarms.OrderBy(a => a.StartedAt).ToList());

        void Add(string code, string message, AlarmSeverity severity, string device, DateOnly date, HourRange range)
        {
            var start = _plant.AtLocal(date, TimeSpan.FromHours(range.Start));
            var end = _plant.AtLocal(date, TimeSpan.FromHours(range.End));
            if (start >= from && start < to && start <= now)
            {
                alarms.Add(new Alarm($"{code}-{date:yyyyMMdd}", device, code, message, severity, start, end <= now ? end : null));
            }
        }
    }

    // ---------- internals ----------

    private List<EnergyDay> DailyEnergy(DateOnly from, DateOnly to)
    {
        var (today, minute) = Now();
        var result = new List<EnergyDay>();
        for (var date = Max(from, Earliest(today)); date <= to && date <= today; date = date.AddDays(1))
        {
            var day = Day(date);
            result.Add(date == today
                ? new EnergyDay(date, day.Totals[minute].ToTotals())
                : day.Scenario.IsMissingDay
                    ? EnergyDay.Missing(date)
                    : new EnergyDay(date, day.Totals[DayModel.MinutesPerDay].ToTotals()));
        }

        return result;
    }

    private PowerFrame Frame(DateOnly date, int minute, in MinuteSample s)
    {
        var gridW = Watts(s.GridKw);
        return new PowerFrame(
            _plant.AtLocal(date, TimeSpan.FromMinutes(minute)),
            PvPowerW: Watts(s.PvKw),
            Pv1PowerW: Watts(s.Pv1Kw),
            Pv2PowerW: Watts(s.Pv2Kw),
            LoadPowerW: Watts(s.LoadKw),
            BatteryPowerW: Watts(s.BatteryKw),
            GridPowerW: gridW,
            BatterySocPct: _plant.Battery is null ? null : Math.Round(s.Soc * 100),
            GridState: PowerFrame.ClassifyGrid(gridW, gridAvailable: !s.Outage));
    }

    private static double Watts(double kw) => Math.Round(kw * 1000);

    private (DateOnly Date, int Minute) Now()
    {
        var local = _plant.ToLocal(_time.GetUtcNow());
        return (DateOnly.FromDateTime(local.DateTime), Math.Clamp((int)local.TimeOfDay.TotalMinutes, 0, DayModel.MinutesPerDay - 1));
    }

    private DateOnly Earliest(DateOnly today) => today.AddDays(-_options.HistoryDays + 1);

    private bool InHistory(DateOnly date, DateOnly today) => date >= Earliest(today);

    private static DateOnly Max(DateOnly a, DateOnly b) => a > b ? a : b;

    /// <summary>
    /// A day starts with the battery where the previous day left it (an evening outage means a lower start).
    /// The previous day itself starts from the profile default, so each day costs two simulations at most.
    /// </summary>
    internal SimulatedDay Day(DateOnly date)
    {
        if (_days.TryGetValue(date, out var cached))
        {
            return cached;
        }

        if (_days.Count > MaxCachedDays)
        {
            _days.Clear();
        }

        var yesterday = DayModel.Simulate(_plant, DayScenario.Create(_plant, _options, date.AddDays(-1)), DayModel.DefaultStartSoc(_plant.Profile));
        var start = yesterday.EndSoc ?? 0;
        var day = DayModel.Simulate(_plant, DayScenario.Create(_plant, _options, date), start);
        return _days.GetOrAdd(date, day);
    }
}
