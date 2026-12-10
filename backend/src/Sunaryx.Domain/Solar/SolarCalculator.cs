using Sunaryx.Domain.Plants;

namespace Sunaryx.Domain.Solar;

/// <summary>Sun times of one plant day, as instants and as plant-local decimal hours.</summary>
public sealed record SunTimes(DateTimeOffset Sunrise, DateTimeOffset SolarNoon, DateTimeOffset Sunset, double SunriseHour, double SunsetHour)
{
    public double DaylightHours => SunsetHour - SunriseHour;

    public bool IsDaylight(double localHour) => localHour > SunriseHour && localHour < SunsetHour;
}

/// <summary>
/// Sunrise / sunset from the standard sunrise equation (NOAA / Meeus approximation, ±1–2 min at mid latitudes).
/// Used by the simulator's sun model and by the polling policy (poll faster in daylight).
/// </summary>
public static class SolarCalculator
{
    private const double J2000 = 2451545.0;
    private static readonly DateTimeOffset J2000Epoch = new(2000, 1, 1, 12, 0, 0, TimeSpan.Zero);
    private static readonly int J2000DayNumber = new DateOnly(2000, 1, 1).DayNumber;

    public static SunTimes For(Plant plant, DateOnly date)
    {
        ArgumentNullException.ThrowIfNull(plant);
        var (rise, noon, set) = Compute(date, plant.Location.Latitude, plant.Location.Longitude);
        var start = plant.AtLocal(date, TimeSpan.Zero);
        return new SunTimes(rise, noon, set, (rise - start).TotalHours, (set - start).TotalHours);
    }

    /// <summary>Sunrise, solar noon and sunset (UTC instants) for the calendar day <paramref name="date"/> at the given place.</summary>
    public static (DateTimeOffset Sunrise, DateTimeOffset SolarNoon, DateTimeOffset Sunset) Compute(DateOnly date, double latitude, double longitude)
    {
        // days since J2000 to the mean solar noon at this longitude
        var n = date.DayNumber - J2000DayNumber;
        var meanNoon = n - longitude / 360.0;
        var m = Normalize(357.5291 + 0.98560028 * meanNoon);
        var mRad = Rad(m);
        var center = 1.9148 * Math.Sin(mRad) + 0.0200 * Math.Sin(2 * mRad) + 0.0003 * Math.Sin(3 * mRad);
        var lambda = Rad(Normalize(m + center + 180 + 102.9372));
        var transit = J2000 + meanNoon + 0.0053 * Math.Sin(mRad) - 0.0069 * Math.Sin(2 * lambda);
        var declination = Math.Asin(Math.Sin(lambda) * Math.Sin(Rad(23.4397)));
        var phi = Rad(latitude);
        // −0.833° = refraction + solar disc radius
        var cosHourAngle = (Math.Sin(Rad(-0.833)) - Math.Sin(phi) * Math.Sin(declination)) / (Math.Cos(phi) * Math.Cos(declination));
        var hourAngle = Math.Acos(Math.Clamp(cosHourAngle, -1, 1)) * 180 / Math.PI;
        return (FromJulian(transit - hourAngle / 360), FromJulian(transit), FromJulian(transit + hourAngle / 360));
    }

    private static DateTimeOffset FromJulian(double jd) => J2000Epoch.AddDays(jd - J2000);

    private static double Rad(double degrees) => degrees * Math.PI / 180;

    private static double Normalize(double degrees) => ((degrees % 360) + 360) % 360;
}
