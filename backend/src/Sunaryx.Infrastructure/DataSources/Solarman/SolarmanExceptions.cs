namespace Sunaryx.Infrastructure.DataSources.Solarman;

/// <summary>The Solarman API (or the network on the way to it) failed. Messages never contain credentials or tokens.</summary>
public class SolarmanApiException : Exception
{
    public SolarmanApiException(string message, string? code = null, Exception? inner = null) : base(message, inner)
    {
        Code = code;
    }

    /// <summary>Solarman's error code (doc.solarmanpv.com section 6), when the API returned one.</summary>
    public string? Code { get; }
}

/// <summary>Raised instead of making a call that would exceed the yearly quota (the API would reject it anyway).</summary>
public sealed class SolarmanQuotaExceededException(int used, int quota)
    : SolarmanApiException($"Solarman yearly call quota reached ({used}/{quota}); no more calls until next year.")
{
    public int Used { get; } = used;
    public int Quota { get; } = quota;
}
