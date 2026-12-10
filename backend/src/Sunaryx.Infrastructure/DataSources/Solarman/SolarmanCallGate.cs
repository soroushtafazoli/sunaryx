using Sunaryx.Application.Polling;
using Microsoft.Extensions.Options;

namespace Sunaryx.Infrastructure.DataSources.Solarman;

/// <summary>
/// Every Solarman call passes through here: caps bursts at <see cref="PollingOptions.MaxCallsPerMinute"/> (the API
/// suspends the app for 2 minutes above 50/min) and counts calls against the yearly quota (ADR 0004).
/// The year counter lives in memory; the ingest worker (T5) may persist it, a restart only makes it start low.
/// </summary>
public sealed class SolarmanCallGate(IOptions<PollingOptions> options, TimeProvider time)
{
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(1);
    private readonly PollingOptions _o = options.Value;
    private readonly Queue<DateTimeOffset> _recent = new();
    private readonly Lock _lock = new();
    private int _year;
    private int _callsThisYear;

    /// <summary>Calls made in the current UTC year by this process.</summary>
    public int CallsThisYear
    {
        get
        {
            lock (_lock)
            {
                RollYear(time.GetUtcNow());
                return _callsThisYear;
            }
        }
    }

    /// <summary>Waits until a call is allowed, then records it. Throws when the yearly quota is used up.</summary>
    public async Task WaitAsync(CancellationToken cancellationToken)
    {
        while (true)
        {
            TimeSpan wait;
            lock (_lock)
            {
                var now = time.GetUtcNow();
                RollYear(now);
                if (_callsThisYear >= _o.YearlyQuota)
                {
                    throw new SolarmanQuotaExceededException(_callsThisYear, _o.YearlyQuota);
                }

                while (_recent.Count > 0 && now - _recent.Peek() >= Window)
                {
                    _recent.Dequeue();
                }

                if (_recent.Count < _o.MaxCallsPerMinute)
                {
                    _recent.Enqueue(now);
                    _callsThisYear++;
                    return;
                }

                wait = _recent.Peek() + Window - now;
            }

            await Task.Delay(wait > TimeSpan.Zero ? wait : TimeSpan.FromMilliseconds(1), time, cancellationToken).ConfigureAwait(false);
        }
    }

    private void RollYear(DateTimeOffset now)
    {
        if (_year != now.Year)
        {
            _year = now.Year;
            _callsThisYear = 0;
        }
    }
}
