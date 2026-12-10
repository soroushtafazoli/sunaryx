using Sunaryx.Application.Configuration;
using Sunaryx.Domain.Plants;
using Sunaryx.Infrastructure.DataSources;
using Sunaryx.Infrastructure.DataSources.Simulation;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace Sunaryx.UnitTests;

internal static class TestPlants
{
    /// <summary>Reference export plant with 5 kWp of PV and a 100 Ah, 51.2 V battery.</summary>
    public static Plant Export() => new PlantOptions().ToPlant();

    public static Plant SelfConsumption() => new PlantOptions
    {
        Profile = PlantProfile.SelfConsumption,
        PeakPowerKw = 5.5,
        InverterRatedPowerKw = 5,
        Battery = new BatteryOptions { CapacityAh = 200, NominalVoltageV = 51.2, ReserveSocPct = 20 },
    }.ToPlant();

    /// <summary>An instant given as Tehran wall-clock time.</summary>
    public static DateTimeOffset Tehran(int year, int month, int day, int hour, int minute = 0) =>
        new(year, month, day, hour, minute, 0, TimeSpan.FromHours(3.5));

    public static FakeTimeProvider Clock(DateTimeOffset now) => new(now);

    public static SimulatorDataSource Simulator(Plant plant, TimeProvider time, Action<SimulatorOptions>? configure = null)
    {
        var options = new SimulatorOptions();
        configure?.Invoke(options);
        return new SimulatorDataSource(plant, Options.Create(options), time);
    }
}
