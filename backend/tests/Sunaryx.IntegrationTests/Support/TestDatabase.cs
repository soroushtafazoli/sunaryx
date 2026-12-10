using Microsoft.Extensions.Configuration;
using Npgsql;

namespace Sunaryx.IntegrationTests.Support;

/// <summary>
/// Where the integration tests find PostgreSQL + TimescaleDB: <c>SUNARYX_TEST_CONNECTION</c>, else the API's
/// <c>ConnectionStrings:Sunaryx</c> from user-secrets (the dev database from <c>docker compose up -d db</c>). Tests never touch
/// that database itself: each run creates and drops its own <c>sunaryx_it_*</c> database next to it.
/// Without a reachable server the database tests are skipped, unless <c>SUNARYX_REQUIRE_DB=1</c> (CI) — then they fail loudly.
/// </summary>
internal static class TestDatabase
{
    private static readonly Lazy<(string? ConnectionString, string? Problem)> Probe = new(ProbeServer);

    public static string? BaseConnectionString => Probe.Value.ConnectionString;

    /// <summary>Why the tests cannot run, or null when they can (or when failing is wanted instead of skipping).</summary>
    public static string? SkipReason =>
        Environment.GetEnvironmentVariable("SUNARYX_REQUIRE_DB") == "1" ? null : Probe.Value.Problem;

    private static (string?, string?) ProbeServer()
    {
        var configured = Environment.GetEnvironmentVariable("SUNARYX_TEST_CONNECTION")
            ?? new ConfigurationBuilder().AddUserSecrets("sunaryx-solar-monitor-api").Build().GetConnectionString("Sunaryx");
        if (string.IsNullOrWhiteSpace(configured))
        {
            return (null, "No database configured: set SUNARYX_TEST_CONNECTION or ConnectionStrings:Sunaryx in the API's user-secrets, and run `docker compose up -d db`.");
        }

        try
        {
            var builder = new NpgsqlConnectionStringBuilder(configured) { Timeout = 3, Pooling = false };
            using var connection = new NpgsqlConnection(builder.ConnectionString);
            connection.Open();
            return (configured, null);
        }
        catch (Exception ex) when (ex is NpgsqlException or System.Net.Sockets.SocketException or TimeoutException)
        {
            return (configured, $"The test database is not reachable ({ex.GetType().Name}). Run `docker compose up -d db`.");
        }
    }
}

/// <summary>A <c>[Fact]</c> that needs the real database; skipped (not failed) when there is none.</summary>
[AttributeUsage(AttributeTargets.Method)]
internal sealed class DatabaseFactAttribute : FactAttribute
{
    public DatabaseFactAttribute()
    {
        Skip = TestDatabase.SkipReason;
    }
}

/// <summary>One throw-away database per test run, created next to the dev one; every test resets its tables.</summary>
public sealed class PostgresFixture : IAsyncLifetime
{
    private static readonly string[] Tables =
        ["power_frames", "energy_days", "readings", "outages", "alarms", "devices", "settings", "live_snapshots"];

    private string? _adminConnection;
    private string? _name;

    public string ConnectionString { get; private set; } = "";

    public async Task InitializeAsync()
    {
        if (TestDatabase.BaseConnectionString is not { } baseConnection || TestDatabase.SkipReason is not null)
        {
            return;   // tests are skipped
        }

        _adminConnection = new NpgsqlConnectionStringBuilder(baseConnection) { Pooling = false }.ConnectionString;
        _name = "sunaryx_it_" + Guid.NewGuid().ToString("N")[..10];
        await using (var admin = new NpgsqlConnection(_adminConnection))
        {
            await admin.OpenAsync();
            await using var create = new NpgsqlCommand($"CREATE DATABASE {_name}", admin);
            await create.ExecuteNonQueryAsync();
        }

        ConnectionString = new NpgsqlConnectionStringBuilder(baseConnection) { Database = _name, Pooling = true, MaxPoolSize = 20 }.ConnectionString;
    }

    /// <summary>Empties every table (if the schema exists yet) so a test starts from nothing.</summary>
    public async Task ResetAsync()
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        var sql = $"DO $$ BEGIN IF to_regclass('power_frames') IS NOT NULL THEN TRUNCATE {string.Join(", ", Tables)}; END IF; END $$;";
        await using var command = new NpgsqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync();
    }

    public async Task<T?> ScalarAsync<T>(string sql)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        return await command.ExecuteScalarAsync() is T value ? value : default;
    }

    public async Task DisposeAsync()
    {
        if (_name is null)
        {
            return;
        }

        NpgsqlConnection.ClearAllPools();
        await using var admin = new NpgsqlConnection(_adminConnection);
        await admin.OpenAsync();
        await using var drop = new NpgsqlCommand($"DROP DATABASE IF EXISTS {_name} WITH (FORCE)", admin);
        await drop.ExecuteNonQueryAsync();
    }
}

/// <summary>All database tests share one server database, so they must not run in parallel with each other.</summary>
[CollectionDefinition(Name)]
public sealed class DatabaseTestGroup : ICollectionFixture<PostgresFixture>
{
    public const string Name = "database";
}
