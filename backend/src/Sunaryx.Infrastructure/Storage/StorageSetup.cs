using Sunaryx.Application.Abstractions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Sunaryx.Infrastructure.Storage;

/// <summary>Database settings (<c>Sunaryx:Database</c>). The connection string itself is <c>ConnectionStrings:Sunaryx</c> (user-secrets).</summary>
public sealed class DatabaseOptions
{
    public const string Section = "Sunaryx:Database";

    /// <summary>Apply pending EF migrations when the app starts. Fine for one instance; turn off to migrate in the pipeline.</summary>
    public bool MigrateOnStart { get; set; } = true;
}

public static class StorageServiceCollectionExtensions
{
    public const string ConnectionStringName = "Sunaryx";

    /// <summary>Adds a readiness check that the database answers (<c>/health</c>).</summary>
    public static IHealthChecksBuilder AddSunaryxDatabaseCheck(this IHealthChecksBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        return builder.AddDbContextCheck<SunaryxDbContext>("database");
    }

    /// <summary>Registers the DbContext, the telemetry ports and the settings store. Needs <c>ConnectionStrings:Sunaryx</c>.</summary>
    public static IServiceCollection AddSunaryxStorage(this IServiceCollection services, IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(configuration);
        services.AddOptions<DatabaseOptions>().Bind(configuration.GetSection(DatabaseOptions.Section));

        services.AddDbContext<SunaryxDbContext>((sp, options) =>
        {
            // resolved lazily so the message names the missing setting instead of failing deep inside Npgsql
            var connection = sp.GetRequiredService<IConfiguration>().GetConnectionString(ConnectionStringName);
            if (string.IsNullOrWhiteSpace(connection))
            {
                throw new InvalidOperationException(
                    "ConnectionStrings:Sunaryx is not set. Start the database (docker compose up -d db) and store the connection string with "
                    + "dotnet user-secrets or the ConnectionStrings__Sunaryx environment variable (see backend/README.md).");
            }

            options.UseNpgsql(connection, npgsql => npgsql.MigrationsHistoryTable("__ef_migrations_history"));
        });

        services.AddSingleton(sp => new ActiveSource(sp.GetRequiredService<IInverterDataSource>().Name));
        services.AddScoped<TelemetryRepository>();
        services.AddScoped<ITelemetryStore>(sp => sp.GetRequiredService<TelemetryRepository>());
        services.AddScoped<ITelemetryReader>(sp => sp.GetRequiredService<TelemetryRepository>());
        services.AddScoped<ISettingsStore, SettingsRepository>();

        // order matters: hosted services start one after another, so the schema exists before the worker polls
        services.AddHostedService<DatabaseMigrator>();
        return services;
    }
}

/// <summary>Applies pending migrations (creates the hypertables on first start) before the ingest worker begins.</summary>
internal sealed partial class DatabaseMigrator(IServiceScopeFactory scopes, IOptions<DatabaseOptions> options, ILogger<DatabaseMigrator> logger) : IHostedService
{
    public async Task StartAsync(CancellationToken cancellationToken)
    {
        if (!options.Value.MigrateOnStart)
        {
            return;
        }

        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<SunaryxDbContext>();
        await db.Database.MigrateAsync(cancellationToken).ConfigureAwait(false);
        LogMigrated();
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    [LoggerMessage(Level = LogLevel.Information, Message = "Database schema is up to date")]
    private partial void LogMigrated();
}

/// <summary>Lets <c>dotnet ef migrations add</c> build the model without a running app or database.</summary>
internal sealed class SunaryxDbContextFactory : IDesignTimeDbContextFactory<SunaryxDbContext>
{
    public SunaryxDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<SunaryxDbContext>()
            .UseNpgsql("Host=localhost;Database=sunaryx_design_time", npgsql => npgsql.MigrationsHistoryTable("__ef_migrations_history"))
            .Options);
}
