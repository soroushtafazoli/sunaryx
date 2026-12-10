using System.ComponentModel.DataAnnotations;

namespace Sunaryx.Application.Ingest;

/// <summary>Ingest worker settings (<c>Sunaryx:Ingest</c>). How often the live poll runs comes from <c>Sunaryx:Polling</c> (ADR 0004).</summary>
public sealed class IngestOptions
{
    public const string Section = "Sunaryx:Ingest";

    /// <summary>Turn the background worker off (tests, or an API-only replica).</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>On start: fetch daily energy for this many days back if the store is missing any of them.</summary>
    [Range(0, 3650)]
    public int BackfillEnergyDays { get; set; } = 400;

    /// <summary>On start: fetch the frames of this many past days if the store has none for them.</summary>
    [Range(0, 60)]
    public int BackfillFrameDays { get; set; } = 7;

    /// <summary>Re-fetch today's frames this often (fills what the live polls missed).</summary>
    [Range(5, 1440)]
    public int FramesSyncMinutes { get; set; } = 60;

    [Range(5, 10080)]
    public int DevicesSyncMinutes { get; set; } = 720;

    [Range(5, 10080)]
    public int AlarmsSyncMinutes { get; set; } = 720;

    /// <summary>Each alarm sync asks for alarms of this many past days.</summary>
    [Range(1, 90)]
    public int AlarmLookbackDays { get; set; } = 7;

    /// <summary>Frames further apart than this are reported as a data gap (night polls are 15 min apart).</summary>
    [Range(6, 240)]
    public int GapThresholdMinutes { get; set; } = 20;

    /// <summary>Outage detection re-reads this many hours of frames on each poll.</summary>
    [Range(1, 168)]
    public int OutageLookbackHours { get; set; } = 36;
}
