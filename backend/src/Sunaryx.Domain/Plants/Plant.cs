namespace Sunaryx.Domain.Plants;

/// <summary>
/// How the plant's energy is used, which decides what the dashboard emphasises.
/// <see cref="ExportSale"/>: production is primarily sold and the battery is reserved for grid outages.
/// <see cref="SelfConsumption"/>: a generic hybrid home that uses its own solar first.
/// </summary>
public enum PlantProfile
{
    ExportSale,
    SelfConsumption,
}

/// <summary>Plant position, used for sunrise/sunset. City-level precision is enough.</summary>
public sealed record GeoLocation
{
    public GeoLocation(double latitude, double longitude)
    {
        Latitude = Guard.InRange(latitude, -90, 90, nameof(latitude));
        Longitude = Guard.InRange(longitude, -180, 180, nameof(longitude));
    }

    public double Latitude { get; }

    /// <summary>Degrees, east positive.</summary>
    public double Longitude { get; }
}

/// <summary>Battery bank. Capacity is derived from amp-hours × nominal voltage (e.g. 100 Ah × 51.2 V = 5.12 kWh).</summary>
public sealed record BatterySpec
{
    public BatterySpec(double capacityAh, double nominalVoltageV, double reserveSocPct)
    {
        CapacityAh = Guard.Positive(capacityAh, nameof(capacityAh));
        NominalVoltageV = Guard.Positive(nominalVoltageV, nameof(nominalVoltageV));
        ReserveSocPct = Guard.InRange(reserveSocPct, 0, 100, nameof(reserveSocPct));
    }

    public double CapacityAh { get; }
    public double NominalVoltageV { get; }

    /// <summary>The inverter stops discharging at this state of charge.</summary>
    public double ReserveSocPct { get; }

    public double CapacityKwh => CapacityAh * NominalVoltageV / 1000;

    /// <summary>Energy that can still be drawn before the reserve is reached.</summary>
    public double UsableKwhAt(double socPct) =>
        Math.Max(0, Math.Clamp(socPct, 0, 100) - ReserveSocPct) / 100 * CapacityKwh;
}

/// <summary>The monitored plant. Configuration-owned: one plant per deployment.</summary>
public sealed record Plant
{
    public Plant(
        string id,
        string name,
        PlantProfile profile,
        double peakPowerKw,
        double inverterRatedPowerKw,
        BatterySpec? battery,
        GeoLocation location,
        string timeZoneId)
    {
        Id = Guard.NotBlank(id, nameof(id));
        Name = Guard.NotBlank(name, nameof(name));
        Profile = profile;
        PeakPowerKw = Guard.Positive(peakPowerKw, nameof(peakPowerKw));
        InverterRatedPowerKw = Guard.Positive(inverterRatedPowerKw, nameof(inverterRatedPowerKw));
        Battery = battery;
        Location = location ?? throw new ArgumentNullException(nameof(location));
        TimeZone = TimeZoneInfo.FindSystemTimeZoneById(Guard.NotBlank(timeZoneId, nameof(timeZoneId)));
        TimeZoneId = timeZoneId;
    }

    public string Id { get; }
    public string Name { get; }
    public PlantProfile Profile { get; }

    /// <summary>Installed PV capacity (kWp).</summary>
    public double PeakPowerKw { get; }

    /// <summary>AC rating of the inverter (kW); production is clipped below this.</summary>
    public double InverterRatedPowerKw { get; }

    public BatterySpec? Battery { get; }
    public GeoLocation Location { get; }

    /// <summary>IANA id, e.g. <c>Asia/Tehran</c>. Plant days (<see cref="DateOnly"/>) are in this zone.</summary>
    public string TimeZoneId { get; }

    public TimeZoneInfo TimeZone { get; }

    /// <summary>The same plant with another battery reserve (a user setting). A plant without a battery is returned unchanged.</summary>
    public Plant WithReserve(double reserveSocPct) =>
        Battery is { } b
            ? new Plant(Id, Name, Profile, PeakPowerKw, InverterRatedPowerKw,
                new BatterySpec(b.CapacityAh, b.NominalVoltageV, reserveSocPct), Location, TimeZoneId)
            : this;

    /// <summary>The plant with another display name (a user setting). Blank keeps the configured name.</summary>
    public Plant WithName(string? name) =>
        string.IsNullOrWhiteSpace(name)
            ? this
            : new Plant(Id, name.Trim(), Profile, PeakPowerKw, InverterRatedPowerKw, Battery, Location, TimeZoneId);

    /// <summary>The plant's calendar day at <paramref name="instant"/>.</summary>
    public DateOnly LocalDate(DateTimeOffset instant) => DateOnly.FromDateTime(ToLocal(instant).DateTime);

    public DateTimeOffset ToLocal(DateTimeOffset instant) => TimeZoneInfo.ConvertTime(instant, TimeZone);

    /// <summary>The instant of a plant-local wall-clock time.</summary>
    public DateTimeOffset AtLocal(DateOnly date, TimeSpan timeOfDay)
    {
        var local = date.ToDateTime(TimeOnly.MinValue).Add(timeOfDay);
        return new DateTimeOffset(local, TimeZone.GetUtcOffset(local));
    }

    /// <summary>[start, end) of a plant day as instants.</summary>
    public (DateTimeOffset Start, DateTimeOffset End) DayBounds(DateOnly date) =>
        (AtLocal(date, TimeSpan.Zero), AtLocal(date.AddDays(1), TimeSpan.Zero));
}
