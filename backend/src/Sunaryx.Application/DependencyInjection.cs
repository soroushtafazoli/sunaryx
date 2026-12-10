using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Configuration;
using Sunaryx.Application.Devices;
using Sunaryx.Application.Energy;
using Sunaryx.Application.Frames;
using Sunaryx.Application.Ingest;
using Sunaryx.Application.Live;
using Sunaryx.Application.Outages;
using Sunaryx.Application.Polling;
using Sunaryx.Application.Settings;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace Sunaryx.Application;

public static class DependencyInjection
{
    /// <summary>Options, the plant, and the use cases. Data sources come from Infrastructure.</summary>
    public static IServiceCollection AddSunaryxApplication(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<PlantOptions>().Bind(configuration.GetSection(PlantOptions.Section)).ValidateOnStart();
        services.AddSingleton<IValidateOptions<PlantOptions>, PlantOptionsValidator>();
        services.AddOptions<BackupOptions>().Bind(configuration.GetSection(BackupOptions.Section)).ValidateDataAnnotations().ValidateOnStart();
        services.AddOptions<LiveOptions>().Bind(configuration.GetSection(LiveOptions.Section)).ValidateDataAnnotations().ValidateOnStart();
        services.AddOptions<PollingOptions>().Bind(configuration.GetSection(PollingOptions.Section)).ValidateDataAnnotations().ValidateOnStart();

        services.AddOptions<IngestOptions>().Bind(configuration.GetSection(IngestOptions.Section)).ValidateDataAnnotations().ValidateOnStart();

        services.AddSingleton(sp => sp.GetRequiredService<IOptions<PlantOptions>>().Value.ToPlant());
        services.TryAddSingleton(TimeProvider.System);

        services.AddSingleton<PollingPolicy>();
        services.TryAddSingleton<ILiveNotifier, NullLiveNotifier>();

        services.AddSingleton<IngestState>();
        services.AddScoped<IngestService>();
        services.AddScoped<SettingsService>();
        services.AddScoped<GetLiveSnapshotHandler>();
        services.AddScoped<GetFramesHandler>();
        services.AddScoped<GetReadingsHandler>();
        services.AddScoped<GetEnergyHandler>();
        services.AddScoped<GetOutagesHandler>();
        services.AddScoped<GetDevicesHandler>();
        services.AddScoped<GetAlarmsHandler>();
        services.AddScoped<AcknowledgeAlarmHandler>();
        return services;
    }
}
