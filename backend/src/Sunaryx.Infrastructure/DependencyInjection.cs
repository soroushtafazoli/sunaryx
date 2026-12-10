using Sunaryx.Application.Abstractions;
using Sunaryx.Infrastructure.DataSources;
using Sunaryx.Infrastructure.DataSources.Simulation;
using Sunaryx.Infrastructure.DataSources.Solarman;
using Sunaryx.Infrastructure.Ingest;
using Sunaryx.Infrastructure.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace Sunaryx.Infrastructure;

public static class DependencyInjection
{
    /// <summary>Registers the data source chosen by <c>Sunaryx:DataSource:Kind</c>, the database and the ingest worker.</summary>
    public static IServiceCollection AddSunaryxInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<DataSourceOptions>().Bind(configuration.GetSection(DataSourceOptions.Section));
        services.AddOptions<SimulatorOptions>().Bind(configuration.GetSection(SimulatorOptions.Section)).ValidateDataAnnotations().ValidateOnStart();
        services.AddOptions<SolarmanOptions>().Bind(configuration.GetSection(SolarmanOptions.Section)).ValidateDataAnnotations();

        var kind = configuration.GetSection(DataSourceOptions.Section).Get<DataSourceOptions>()?.Kind ?? DataSourceKind.Simulator;
        switch (kind)
        {
            case DataSourceKind.Simulator:
                services.AddSingleton<IInverterDataSource, SimulatorDataSource>();
                break;
            case DataSourceKind.SolarmanCloud:
                AddSolarman(services);
                break;
            default:
                throw new InvalidOperationException($"Unknown data source kind '{kind}'.");
        }

        services.AddSunaryxStorage(configuration);   // registers the migrator first ...
        services.AddHostedService<IngestWorker>();   // ... so the schema exists when the worker starts
        return services;
    }

    private static void AddSolarman(IServiceCollection services)
    {
        // fail at start-up, with a message that names the settings, instead of on the first poll
        services.AddOptions<SolarmanOptions>().Validate(
            o => o.HasCredentials,
            "Sunaryx:DataSource:Kind is SolarmanCloud but Sunaryx:Solarman AppId, AppSecret, Email and PasswordSha256 are not all set "
            + "(use dotnet user-secrets or Sunaryx__Solarman__* environment variables).")
            .ValidateOnStart();

        // one gate and one client for the process: the rate limit and the token cache must be shared
        services.AddSingleton<SolarmanCallGate>();
        services.AddHttpClient<SolarmanApiClient>((sp, http) =>
        {
            var o = sp.GetRequiredService<IOptions<SolarmanOptions>>().Value;
            http.BaseAddress = o.BaseUrl;
            http.Timeout = TimeSpan.FromSeconds(o.RequestTimeoutSeconds);
        }).ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(15) });
        services.AddSingleton<IInverterDataSource, SolarmanDataSource>();
    }
}
