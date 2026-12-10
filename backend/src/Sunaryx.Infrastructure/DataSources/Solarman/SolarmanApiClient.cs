using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Sunaryx.Infrastructure.DataSources.Solarman;

/// <summary>
/// Thin, typed client for the Solarman OpenAPI: fetches and caches the bearer token (valid ~60 days, renewed
/// shortly before it ends or when the API rejects it), keeps within the rate limit / yearly quota
/// (<see cref="SolarmanCallGate"/>) and retries transient failures with exponential backoff.
/// It returns the API's own shapes; <see cref="SolarmanMapper"/> turns them into domain types.
/// </summary>
internal sealed partial class SolarmanApiClient(
    HttpClient http,
    IOptions<SolarmanOptions> options,
    SolarmanCallGate gate,
    TimeProvider time,
    ILogger<SolarmanApiClient> logger) : IDisposable
{
    private static readonly TimeSpan DefaultTokenLifetime = TimeSpan.FromDays(60);

    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.AllowReadingFromString,
    };

    private readonly SolarmanOptions _o = options.Value;
    private readonly SemaphoreSlim _tokenLock = new(1, 1);
    private string? _token;
    private DateTimeOffset _tokenRenewAt;
    private SolarmanApiException? _loginRefusal;
    private DateTimeOffset _loginPausedUntil;

    // ---- endpoints (paths and bodies per doc.solarmanpv.com) ----

    public Task<StationListResponse> ListStationsAsync(CancellationToken ct) =>
        PostAsync<StationListResponse>("/station/v1.0/list", new { page = 1, size = 20 }, ct);

    public Task<RealTimeResponse> GetRealTimeAsync(string stationId, CancellationToken ct) =>
        PostAsync<RealTimeResponse>("/station/v1.0/realTime", new { stationId = Id(stationId) }, ct);

    /// <summary>timeType 1 = 5-min frames of one day, 2 = days (≤ 30), 3 = months (≤ 12). Dates as yyyy-MM-dd / yyyy-MM.</summary>
    public Task<StationHistoryResponse> GetStationHistoryAsync(string stationId, int timeType, string start, string end, CancellationToken ct) =>
        PostAsync<StationHistoryResponse>(
            "/station/v1.0/history", new { stationId = Id(stationId), timeType, startTime = start, endTime = end }, ct);

    public Task<DeviceListResponse> ListDevicesAsync(string stationId, CancellationToken ct) =>
        PostAsync<DeviceListResponse>("/station/v1.0/device", new { stationId = Id(stationId), page = 1, size = 50 }, ct);

    public Task<CurrentDataResponse> GetCurrentDataAsync(string deviceSn, CancellationToken ct) =>
        PostAsync<CurrentDataResponse>("/device/v1.0/currentData", new { deviceSn }, ct);

    public Task<AlertListResponse> GetAlertsAsync(string stationId, string start, string end, int page, int size, CancellationToken ct) =>
        PostAsync<AlertListResponse>(
            "/station/v1.0/alert", new { stationId = Id(stationId), startTime = start, endTime = end, page, size }, ct);

    // ---- plumbing ----

    // Real ids are integers; redacted samples used in tests are not — send whichever the id is.
    private static object Id(string id) => long.TryParse(id, NumberStyles.None, CultureInfo.InvariantCulture, out var n) ? n : id;

    private async Task<T> PostAsync<T>(string path, object body, CancellationToken ct)
        where T : SolarmanResponse
    {
        var refreshedToken = false;
        for (var attempt = 0; ; attempt++)
        {
            var token = await GetTokenAsync(ct).ConfigureAwait(false);
            using var request = new HttpRequestMessage(HttpMethod.Post, $"{path}?language=en")
            {
                Content = JsonContent.Create(body),
            };
            request.Headers.Authorization = new AuthenticationHeaderValue("bearer", token);

            await gate.WaitAsync(ct).ConfigureAwait(false);

            HttpResponseMessage response;
            try
            {
                response = await http.SendAsync(request, ct).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is HttpRequestException || (ex is OperationCanceledException && !ct.IsCancellationRequested))
            {
                await BackoffOrThrowAsync(path, attempt, ex.Message, null, ex, ct).ConfigureAwait(false);
                continue;
            }

            using (response)
            {
                if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
                {
                    if (refreshedToken)
                    {
                        throw new SolarmanApiException($"Solarman rejected the access token for {path} ({(int)response.StatusCode}).");
                    }

                    refreshedToken = true;
                    InvalidateToken();
                    continue;
                }

                if (response.StatusCode == HttpStatusCode.TooManyRequests || (int)response.StatusCode >= 500)
                {
                    await BackoffOrThrowAsync(path, attempt, $"HTTP {(int)response.StatusCode}", response.Headers.RetryAfter?.Delta, null, ct)
                        .ConfigureAwait(false);
                    continue;
                }

                if (!response.IsSuccessStatusCode)
                {
                    throw new SolarmanApiException($"Solarman call {path} failed with HTTP {(int)response.StatusCode}.");
                }

                var result = await ReadAsync<T>(response, path, ct).ConfigureAwait(false);
                if (result.Success == false || (result.Success is null && result.Code is not null))
                {
                    // an expired / revoked token is reported in the body as well as with 401
                    if (!refreshedToken && LooksLikeAuthFailure(result))
                    {
                        refreshedToken = true;
                        InvalidateToken();
                        continue;
                    }

                    throw new SolarmanApiException($"Solarman call {path} failed: {result.Msg ?? "no message"} (code {result.Code ?? "?"}).", result.Code);
                }

                return result;
            }
        }
    }

    private static bool LooksLikeAuthFailure(SolarmanResponse r) =>
        r.Msg?.Contains("token", StringComparison.OrdinalIgnoreCase) == true
        || r.Msg?.Contains("unauthorized", StringComparison.OrdinalIgnoreCase) == true;

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response, string path, CancellationToken ct)
        where T : SolarmanResponse
    {
        try
        {
            return await response.Content.ReadFromJsonAsync<T>(Json, ct).ConfigureAwait(false)
                ?? throw new SolarmanApiException($"Solarman call {path} returned an empty body.");
        }
        catch (JsonException ex)
        {
            throw new SolarmanApiException($"Solarman call {path} returned unreadable JSON.", inner: ex);
        }
    }

    private async Task BackoffOrThrowAsync(string path, int attempt, string reason, TimeSpan? retryAfter, Exception? inner, CancellationToken ct)
    {
        if (attempt >= _o.MaxRetries)
        {
            throw new SolarmanApiException($"Solarman call {path} failed after {attempt + 1} attempts: {reason}.", inner: inner);
        }

        var delay = TimeSpan.FromSeconds(_o.RetryBaseDelaySeconds * Math.Pow(2, attempt));
        if (retryAfter is { } ra && ra > delay)
        {
            delay = ra;
        }

        LogRetry(logger, path, reason, attempt + 1, _o.MaxRetries, delay.TotalSeconds);
        await Task.Delay(delay, time, ct).ConfigureAwait(false);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Solarman call {Path} failed ({Reason}); retry {Attempt}/{Max} in {Delay}s")]
    private static partial void LogRetry(ILogger logger, string path, string reason, int attempt, int max, double delay);

    [LoggerMessage(Level = LogLevel.Error, Message = "Solarman refused the login (code {Code}); no new login for {Minutes} min")]
    private static partial void LogLoginPaused(ILogger logger, string code, int minutes);

    public void Dispose() => _tokenLock.Dispose();

    // ---- token ----

    private void InvalidateToken()
    {
        _token = null;
    }

    private async Task<string> GetTokenAsync(CancellationToken ct)
    {
        if (_token is { } cached && time.GetUtcNow() < _tokenRenewAt)
        {
            return cached;
        }

        await _tokenLock.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            if (_token is { } again && time.GetUtcNow() < _tokenRenewAt)
            {
                return again;
            }

            if (!_o.HasCredentials)
            {
                throw new SolarmanApiException(
                    "Solarman credentials are not configured. Set Sunaryx:Solarman:AppId, AppSecret, Email and PasswordSha256 with dotnet user-secrets.");
            }

            // a refused login is not repeated by every caller: wait out the pause, then try once more
            if (_loginRefusal is { } refusal && time.GetUtcNow() < _loginPausedUntil)
            {
                throw new SolarmanApiException(
                    string.Create(CultureInfo.InvariantCulture, $"{refusal.Message} No new login before {_loginPausedUntil:yyyy-MM-dd HH:mm} UTC."),
                    refusal.Code);
            }

            try
            {
                var fetched = await FetchTokenAsync(ct).ConfigureAwait(false);
                _token = fetched;
                _loginRefusal = null;
                return fetched;
            }
            catch (SolarmanApiException ex) when (ex.Code is not null)
            {
                _loginRefusal = ex;
                _loginPausedUntil = time.GetUtcNow().AddMinutes(_o.LoginPauseAfterRefusalMinutes);
                LogLoginPaused(logger, ex.Code, _o.LoginPauseAfterRefusalMinutes);
                throw;
            }
        }
        finally
        {
            _tokenLock.Release();
        }
    }

    private async Task<string> FetchTokenAsync(CancellationToken ct)
    {
        for (var attempt = 0; ; attempt++)
        {
            await gate.WaitAsync(ct).ConfigureAwait(false);
            var url = $"/account/v1.0/token?appId={Uri.EscapeDataString(_o.AppId!)}&language=en";
            using var request = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = JsonContent.Create(new { appSecret = _o.AppSecret, email = _o.Email, password = _o.PasswordSha256 }),
            };

            HttpResponseMessage response;
            try
            {
                response = await http.SendAsync(request, ct).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is HttpRequestException || (ex is OperationCanceledException && !ct.IsCancellationRequested))
            {
                await BackoffOrThrowAsync("token", attempt, ex.Message, null, ex, ct).ConfigureAwait(false);
                continue;
            }

            using (response)
            {
                if (response.StatusCode == HttpStatusCode.TooManyRequests || (int)response.StatusCode >= 500)
                {
                    await BackoffOrThrowAsync("token", attempt, $"HTTP {(int)response.StatusCode}", response.Headers.RetryAfter?.Delta, null, ct).ConfigureAwait(false);
                    continue;
                }

                // a wrong password must not be retried: repeated bad logins can lock the account
                var result = await ReadAsync<TokenResponse>(response, "token", ct).ConfigureAwait(false);
                if (string.IsNullOrEmpty(result.AccessToken))
                {
                    throw new SolarmanApiException($"Solarman login failed: {result.Msg ?? "no token returned"} (code {result.Code ?? "?"}).", result.Code);
                }

                var lifetime = result.ExpiresIn is > 0 ? TimeSpan.FromSeconds(result.ExpiresIn.Value) : DefaultTokenLifetime;
                var renewBefore = TimeSpan.FromDays(_o.TokenRenewBeforeExpiryDays);
                _tokenRenewAt = time.GetUtcNow() + (lifetime > renewBefore ? lifetime - renewBefore : TimeSpan.Zero);
                return result.AccessToken;
            }
        }
    }
}
