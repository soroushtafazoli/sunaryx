using System.ComponentModel.DataAnnotations;

namespace Sunaryx.Infrastructure.DataSources.Solarman;

/// <summary>
/// Solarman OpenAPI settings (<c>Sunaryx:Solarman</c>). Only <see cref="BaseUrl"/> and the tuning values belong in
/// appsettings; the credentials are secrets and come from <c>dotnet user-secrets</c> or environment variables
/// (<c>Sunaryx__Solarman__AppId</c>, …). Never commit or log them.
/// </summary>
public sealed class SolarmanOptions
{
    public const string Section = "Sunaryx:Solarman";

    public Uri BaseUrl { get; set; } = new("https://globalapi.solarmanpv.com");
    public string? AppId { get; set; }
    public string? AppSecret { get; set; }
    public string? Email { get; set; }

    /// <summary>SHA-256 of the account password, lower-case hex (the API never takes the plain password).</summary>
    public string? PasswordSha256 { get; set; }

    /// <summary>Optional: pin the station. Default = the first station of the account.</summary>
    public string? StationId { get; set; }

    /// <summary>Optional: pin the inverter. Default = the first INVERTER device of the station.</summary>
    public string? InverterSn { get; set; }

    /// <summary>Per-request timeout (the 24 h raw-frame call is never used, so responses are small).</summary>
    [Range(1, 300)]
    public int RequestTimeoutSeconds { get; set; } = 30;

    /// <summary>Retries after the first attempt for network errors, HTTP 5xx and 429.</summary>
    [Range(0, 10)]
    public int MaxRetries { get; set; } = 3;

    /// <summary>First retry delay; doubles each time (2 s, 4 s, 8 s…).</summary>
    [Range(0, 600)]
    public int RetryBaseDelaySeconds { get; set; } = 2;

    /// <summary>The token is renewed when less than this is left of its lifetime (it lasts ~60 days).</summary>
    [Range(0, 30)]
    public int TokenRenewBeforeExpiryDays { get; set; } = 2;

    /// <summary>
    /// After Solarman refuses a login (wrong password, App ID locked…), no new login is tried for this long; calls fail
    /// at once with the same error. Repeated logins from every ingest job could keep a lock in place.
    /// </summary>
    [Range(1, 1440)]
    public int LoginPauseAfterRefusalMinutes { get; set; } = 30;

    public bool HasCredentials =>
        !string.IsNullOrWhiteSpace(AppId) && !string.IsNullOrWhiteSpace(AppSecret)
        && !string.IsNullOrWhiteSpace(Email) && !string.IsNullOrWhiteSpace(PasswordSha256);
}
