using System.Text.Json;
using System.Text.Json.Serialization;

namespace Sunaryx.Infrastructure.DataSources.Solarman;

/// <summary>Reads a JSON number or string as text: Solarman ids and data-point values come as either.</summary>
internal sealed class FlexStringConverter : JsonConverter<string?>
{
    public override string? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        switch (reader.TokenType)
        {
            case JsonTokenType.String:
                return reader.GetString();
            case JsonTokenType.Number:
                return System.Text.Encoding.UTF8.GetString(reader.ValueSpan);
            case JsonTokenType.True:
                return "true";
            case JsonTokenType.False:
                return "false";
            case JsonTokenType.StartObject or JsonTokenType.StartArray:
                reader.Skip();
                return null;
            default:
                return null;
        }
    }

    public override void Write(Utf8JsonWriter writer, string? value, JsonSerializerOptions options) => writer.WriteStringValue(value);
}

/// <summary>Fields every Solarman response carries. <c>code</c> is null on success.</summary>
internal abstract record SolarmanResponse
{
    public bool? Success { get; init; }

    [JsonConverter(typeof(FlexStringConverter))]
    public string? Code { get; init; }

    public string? Msg { get; init; }
}

internal sealed record TokenResponse : SolarmanResponse
{
    [JsonPropertyName("access_token")]
    public string? AccessToken { get; init; }

    /// <summary>Lifetime in seconds.</summary>
    [JsonPropertyName("expires_in")]
    public long? ExpiresIn { get; init; }
}

internal sealed record StationListResponse : SolarmanResponse
{
    public List<StationDto>? StationList { get; init; }
}

internal sealed record StationDto
{
    [JsonConverter(typeof(FlexStringConverter))]
    public string? Id { get; init; }

    public double? InstalledCapacity { get; init; }
    public string? RegionTimezone { get; init; }
}

/// <summary>Station-level live values: W, %, positive battery = charging, positive wire = selling.</summary>
internal sealed record RealTimeResponse : SolarmanResponse
{
    public double? GenerationPower { get; init; }
    public double? UsePower { get; init; }
    public double? BatteryPower { get; init; }
    public double? BatterySoc { get; init; }
    public double? WirePower { get; init; }
    public double? PurchasePower { get; init; }
    public double? GridPower { get; init; }
    public long? LastUpdateTime { get; init; }
}

internal sealed record StationHistoryResponse : SolarmanResponse
{
    public List<StationHistoryItem>? StationDataItems { get; init; }
}

/// <summary>One frame (timeType 1, W), one day (2) or one month (3, kWh) — the same item shape for all three.</summary>
internal sealed record StationHistoryItem
{
    public long? DateTime { get; init; }
    public int? Year { get; init; }
    public int? Month { get; init; }
    public int? Day { get; init; }

    public double? GenerationPower { get; init; }
    public double? UsePower { get; init; }
    public double? BatteryPower { get; init; }
    public double? BatterySoc { get; init; }
    public double? WirePower { get; init; }
    public double? GridPower { get; init; }
    public double? PurchasePower { get; init; }

    public double? GenerationValue { get; init; }
    public double? GridValue { get; init; }
    public double? BuyValue { get; init; }
    public double? UseValue { get; init; }
    public double? ChargeValue { get; init; }
    public double? DischargeValue { get; init; }
}

internal sealed record DeviceListResponse : SolarmanResponse
{
    public List<DeviceItem>? DeviceListItems { get; init; }
}

internal sealed record DeviceItem
{
    [JsonConverter(typeof(FlexStringConverter))]
    public string? DeviceSn { get; init; }

    public string? DeviceType { get; init; }

    /// <summary>1 = online, 0 = offline, 2 = alarm.</summary>
    public int? ConnectStatus { get; init; }

    public long? CollectionTime { get; init; }
}

internal sealed record CurrentDataResponse : SolarmanResponse
{
    public string? DeviceType { get; init; }
    public long? CollectionTime { get; init; }
    public List<DataPoint>? DataList { get; init; }
}

internal sealed record DataPoint
{
    public string? Key { get; init; }
    public string? Name { get; init; }

    [JsonConverter(typeof(FlexStringConverter))]
    public string? Value { get; init; }

    public string? Unit { get; init; }
}

internal sealed record AlertListResponse : SolarmanResponse
{
    public int? Total { get; init; }
    public List<AlertItem>? StationAlertItems { get; init; }
}

internal sealed record AlertItem
{
    [JsonConverter(typeof(FlexStringConverter))]
    public string? DeviceSn { get; init; }

    [JsonConverter(typeof(FlexStringConverter))]
    public string? RuleId { get; init; }

    public string? ShowName { get; init; }
    public string? Addr { get; init; }

    [JsonConverter(typeof(FlexStringConverter))]
    public string? Code { get; init; }

    /// <summary>0 = hint, 1 = warning, 2 = fault.</summary>
    public int? Level { get; init; }

    public long? AlertTime { get; init; }
}
