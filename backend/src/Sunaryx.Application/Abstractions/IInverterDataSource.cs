using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Application.Abstractions;

/// <summary>What a data source can deliver beyond the basics (live snapshot + frames).</summary>
[Flags]
public enum DataSourceCapabilities
{
    None = 0,
    /// <summary>PV1 / PV2 string power and energy.</summary>
    StringData = 1,
    DailyEnergy = 2,
    MonthlyEnergy = 4,
    Devices = 8,
    Alarms = 16,
}

/// <summary>
/// Port to wherever the inverter's data comes from: the Simulator (public demo), Solarman cloud (T4),
/// the dongle over Solarman V5 (T11) or an own ESP32 dongle (T12).
/// <para>
/// Contract (see ADR 0002): values are normalised to W / kWh / % with the sign conventions of
/// <see cref="PowerFrame"/>; days are plant-local (<see cref="Sunaryx.Domain.Plants.Plant.TimeZoneId"/>);
/// frames are returned as recorded, ordered by time, never interpolated (a gap stays a gap);
/// a day the source has no record for is returned as <see cref="EnergyDay.Missing"/>, not zero.
/// Implementations may call remote APIs with quotas: callers (the ingest worker) decide how often.
/// </para>
/// </summary>
public interface IInverterDataSource
{
    /// <summary>Stable short id, e.g. <c>simulator</c>, <c>solarman-cloud</c>.</summary>
    string Name { get; }

    DataSourceCapabilities Capabilities { get; }

    /// <summary>The most recent snapshot the source has, or null if it has never reported.</summary>
    Task<LiveSnapshot?> GetLiveAsync(CancellationToken cancellationToken = default);

    /// <summary>All frames recorded on a plant day (up to now for today).</summary>
    Task<IReadOnlyList<PowerFrame>> GetFramesAsync(DateOnly date, CancellationToken cancellationToken = default);

    /// <summary>One entry per day in [<paramref name="from"/>, <paramref name="to"/>], up to today.</summary>
    Task<IReadOnlyList<EnergyDay>> GetDailyEnergyAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken = default);

    /// <summary>Months of <paramref name="year"/> up to the current one.</summary>
    Task<IReadOnlyList<EnergyMonth>> GetMonthlyEnergyAsync(int year, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<Device>> GetDevicesAsync(CancellationToken cancellationToken = default);

    /// <summary>Alarms that started in [<paramref name="from"/>, <paramref name="to"/>).</summary>
    Task<IReadOnlyList<Alarm>> GetAlarmsAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default);
}
