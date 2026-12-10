using System.ComponentModel.DataAnnotations;

namespace Sunaryx.Infrastructure.DataSources;

public enum DataSourceKind
{
    /// <summary>Deterministic model of the plant — the public demo and local development.</summary>
    Simulator,
    /// <summary>Solarman OpenAPI (T4).</summary>
    SolarmanCloud,
}

/// <summary>Which data source feeds the app (<c>Sunaryx:DataSource</c>).</summary>
public sealed class DataSourceOptions
{
    public const string Section = "Sunaryx:DataSource";

    public DataSourceKind Kind { get; set; } = DataSourceKind.Simulator;
}

public enum SimulatorMode
{
    /// <summary>Each date gets its own seeded weather, outage and data gap — a believable history.</summary>
    Varied,
    /// <summary>Every day is the T1 prototype day: clear, outage 16:30–18:30 with a heater spike, gap 09:05–09:50.</summary>
    ReferenceDay,
}

/// <summary>Simulator settings (<c>Sunaryx:Simulator</c>). The plant itself comes from <c>Sunaryx:Plant</c>.</summary>
public sealed class SimulatorOptions
{
    public const string Section = "Sunaryx:Simulator";

    public SimulatorMode Mode { get; set; } = SimulatorMode.Varied;

    /// <summary>Same seed + same date = same day, across restarts and machines.</summary>
    [Range(0, int.MaxValue)]
    public int Seed { get; set; } = 1405;

    /// <summary>Share of days with a scheduled outage (Varied mode).</summary>
    [Range(0.0, 1.0)]
    public double OutageProbability { get; set; } = 0.55;

    /// <summary>Share of outages during which someone switches on a heavy load (heater / air conditioner).</summary>
    [Range(0.0, 1.0)]
    public double HeavyLoadProbability { get; set; } = 0.15;

    /// <summary>Share of days where the logger drops offline for 20–60 min.</summary>
    [Range(0.0, 1.0)]
    public double GapProbability { get; set; } = 0.3;

    /// <summary>Share of past days the "cloud" has no record for at all.</summary>
    [Range(0.0, 1.0)]
    public double MissingDayProbability { get; set; } = 0.02;

    /// <summary>How far back the simulated monitoring history goes.</summary>
    [Range(1, 3650)]
    public int HistoryDays { get; set; } = 400;
}
