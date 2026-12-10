using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Configuration;
using Sunaryx.Application.Ingest;
using Sunaryx.Application.Live;
using Sunaryx.Application.Polling;
using Sunaryx.Application.Settings;
using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;
using Sunaryx.Infrastructure.DataSources;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace Sunaryx.UnitTests.Support;

/// <summary>Wraps a data source to count calls and to make chosen calls fail.</summary>
internal sealed class SourceSpy(IInverterDataSource inner) : IInverterDataSource
{
    public int LiveCalls { get; private set; }
    public int FrameCalls { get; private set; }
    public int DailyCalls { get; private set; }
    public int DeviceCalls { get; private set; }
    public int AlarmCalls { get; private set; }
    public bool FailLive { get; set; }

    /// <summary>When set, replaces the daily energy answer (to test how leading missing days are handled).</summary>
    public Func<DateOnly, DateOnly, IReadOnlyList<EnergyDay>>? DailyOverride { get; set; }

    public string Name => inner.Name;

    public DataSourceCapabilities Capabilities => inner.Capabilities;

    public Task<LiveSnapshot?> GetLiveAsync(CancellationToken cancellationToken = default)
    {
        LiveCalls++;
        return FailLive ? throw new HttpRequestException("cloud unreachable") : inner.GetLiveAsync(cancellationToken);
    }

    public Task<IReadOnlyList<PowerFrame>> GetFramesAsync(DateOnly date, CancellationToken cancellationToken = default)
    {
        FrameCalls++;
        return inner.GetFramesAsync(date, cancellationToken);
    }

    public Task<IReadOnlyList<EnergyDay>> GetDailyEnergyAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken = default)
    {
        DailyCalls++;
        return DailyOverride is { } o ? Task.FromResult(o(from, to)) : inner.GetDailyEnergyAsync(from, to, cancellationToken);
    }

    public Task<IReadOnlyList<EnergyMonth>> GetMonthlyEnergyAsync(int year, CancellationToken cancellationToken = default) =>
        inner.GetMonthlyEnergyAsync(year, cancellationToken);

    public Task<IReadOnlyList<Device>> GetDevicesAsync(CancellationToken cancellationToken = default)
    {
        DeviceCalls++;
        return inner.GetDevicesAsync(cancellationToken);
    }

    public Task<IReadOnlyList<Alarm>> GetAlarmsAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default)
    {
        AlarmCalls++;
        return inner.GetAlarmsAsync(from, to, cancellationToken);
    }
}

/// <summary>The ingest service wired to the Simulator and an in-memory store, with a clock the test moves.</summary>
internal sealed class IngestHarness
{
    public IngestHarness(DateTimeOffset now, Action<IngestOptions>? configure = null, SimulatorMode mode = SimulatorMode.ReferenceDay)
    {
        Plant = TestPlants.Export();
        Clock = TestPlants.Clock(now);
        Source = new SourceSpy(TestPlants.Simulator(Plant, Clock, o => o.Mode = mode));
        Store = new InMemoryTelemetry(Plant);
        Notifier = new RecordingNotifier();
        Settings = new InMemorySettings();
        State = new IngestState();

        var ingestOptions = new IngestOptions();
        configure?.Invoke(ingestOptions);
        var active = new ActiveSource(Source.Name);
        var settingsService = new SettingsService(Settings, Store, Plant, Options.Create(new PlantOptions()), Options.Create(new BackupOptions()), Clock);
        Live = new GetLiveSnapshotHandler(Store, settingsService, active, Options.Create(new LiveOptions()), Clock);
        Service = new IngestService(
            Source, Store, Store, Live, Notifier, Plant, new PollingPolicy(Plant, Options.Create(new PollingOptions())),
            Options.Create(ingestOptions), State, Clock, NullLogger<IngestService>.Instance);
    }

    public Plant Plant { get; }
    public FakeTimeProvider Clock { get; }
    public SourceSpy Source { get; }
    public InMemoryTelemetry Store { get; }
    public RecordingNotifier Notifier { get; }
    public InMemorySettings Settings { get; }
    public IngestState State { get; }
    public GetLiveSnapshotHandler Live { get; }
    public IngestService Service { get; }

    public void At(int year, int month, int day, int hour, int minute = 0) =>
        Clock.SetUtcNow(TestPlants.Tehran(year, month, day, hour, minute));
}
