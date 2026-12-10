using System.Text.Json;
using System.Text.Json.Serialization;
using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Settings;
using Microsoft.EntityFrameworkCore;

namespace Sunaryx.Infrastructure.Storage;

/// <summary>The owner's settings as one JSON document in the <c>settings</c> table, under the key <c>user</c>.</summary>
internal sealed class SettingsRepository(SunaryxDbContext db, TimeProvider time) : ISettingsStore
{
    internal const string UserKey = "user";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.KebabCaseLower) },
    };

    public async Task<UserSettings?> GetAsync(CancellationToken cancellationToken = default)
    {
        var json = await db.Settings.AsNoTracking()
            .Where(s => s.Key == UserKey)
            .Select(s => s.Value)
            .SingleOrDefaultAsync(cancellationToken).ConfigureAwait(false);
        return json is null ? null : JsonSerializer.Deserialize<UserSettings>(json, Json);
    }

    public async Task SaveAsync(UserSettings settings, CancellationToken cancellationToken = default)
    {
        var json = JsonSerializer.Serialize(settings, Json);
        var now = time.GetUtcNow().UtcDateTime;
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO settings (key, value, updated_at) VALUES ({UserKey}, {json}::jsonb, {now})
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
            """, cancellationToken).ConfigureAwait(false);
    }
}
