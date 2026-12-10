using Sunaryx.Application.Ingest;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Sunaryx.Infrastructure.Ingest;

/// <summary>
/// Background loop around <see cref="IngestService"/> (ADR 0001, 0004): run a cycle in its own scope, sleep for the interval
/// the polling policy asks for, repeat. A cycle that throws is logged and retried a minute later — the worker never dies.
/// </summary>
internal sealed partial class IngestWorker(
    IServiceScopeFactory scopes,
    IOptions<IngestOptions> options,
    TimeProvider time,
    ILogger<IngestWorker> logger) : BackgroundService
{
    private static readonly TimeSpan RetryDelay = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!options.Value.Enabled)
        {
            LogDisabled();
            return;
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            TimeSpan delay;
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                delay = await scope.ServiceProvider.GetRequiredService<IngestService>().RunCycleAsync(stoppingToken).ConfigureAwait(false);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                LogCycleFailed(ex);
                delay = RetryDelay;
            }

            try
            {
                await Task.Delay(delay, time, stoppingToken).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Ingest worker is disabled (Sunaryx:Ingest:Enabled = false)")]
    private partial void LogDisabled();

    [LoggerMessage(Level = LogLevel.Error, Message = "Ingest cycle failed; trying again in a minute")]
    private partial void LogCycleFailed(Exception exception);
}
