using System.ComponentModel.DataAnnotations;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Solar;
using Microsoft.Extensions.Options;

namespace Sunaryx.Application.Polling;

/// <summary>
/// How often the ingest worker polls a quota-limited source (<c>Sunaryx:Polling</c>). Defaults fit the Solarman
/// free tier (200k calls/year, 50/min) with headroom — see ADR 0004.
/// </summary>
public sealed class PollingOptions
{
    public const string Section = "Sunaryx:Polling";

    [Range(1, 60)]
    public int DaylightIntervalMinutes { get; set; } = 5;

    [Range(1, 180)]
    public int NightIntervalMinutes { get; set; } = 15;

    /// <summary>Daylight polling starts this long before sunrise and ends this long after sunset.</summary>
    [Range(0, 180)]
    public int DaylightMarginMinutes { get; set; } = 30;

    /// <summary>API calls per poll (Solarman: station realTime + inverter currentData).</summary>
    [Range(1, 10)]
    public int CallsPerPoll { get; set; } = 2;

    /// <summary>Calls outside the poll loop per day: hourly today-curve sync (24) + daily history (1) + devices (2 × 3) + alarms (2 × 1) + a few spare.</summary>
    [Range(0, 1000)]
    public int ExtraCallsPerDay { get; set; } = 34;

    [Range(1, int.MaxValue)]
    public int YearlyQuota { get; set; } = 200_000;

    /// <summary>Share of the quota the plan may use; the rest is for retries and manual backfills.</summary>
    [Range(0.1, 1.0)]
    public double BudgetShare { get; set; } = 0.85;

    [Range(1, 1000)]
    public int MaxCallsPerMinute { get; set; } = 50;
}

/// <summary>Poll fast while the sun is up (values change), slowly at night (they don't).</summary>
public sealed class PollingPolicy(Plant plant, IOptions<PollingOptions> options)
{
    private readonly PollingOptions _o = options.Value;

    public TimeSpan IntervalAt(DateTimeOffset instant)
    {
        var local = plant.ToLocal(instant);
        var sun = SolarCalculator.For(plant, DateOnly.FromDateTime(local.DateTime));
        var hour = local.TimeOfDay.TotalHours;
        var margin = _o.DaylightMarginMinutes / 60.0;
        var daylight = hour >= sun.SunriseHour - margin && hour < sun.SunsetHour + margin;
        return TimeSpan.FromMinutes(daylight ? _o.DaylightIntervalMinutes : _o.NightIntervalMinutes);
    }

    /// <summary>Planned API calls on one plant day.</summary>
    public int EstimateCallsForDay(DateOnly date)
    {
        var (start, end) = plant.DayBounds(date);
        var polls = 0;
        for (var t = start; t < end; t += IntervalAt(t))
        {
            polls++;
        }

        return polls * _o.CallsPerPoll + _o.ExtraCallsPerDay;
    }

    public int EstimateCallsForYear(int year)
    {
        var total = 0;
        for (var d = new DateOnly(year, 1, 1); d.Year == year; d = d.AddDays(1))
        {
            total += EstimateCallsForDay(d);
        }

        return total;
    }

    public int YearlyBudget => (int)(_o.YearlyQuota * _o.BudgetShare);

    public bool FitsBudget(int year) => EstimateCallsForYear(year) <= YearlyBudget;
}
