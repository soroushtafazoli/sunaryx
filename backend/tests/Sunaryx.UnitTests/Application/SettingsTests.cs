using Sunaryx.Application.Configuration;
using Sunaryx.Application.Settings;
using Sunaryx.Domain.Backup;
using Sunaryx.UnitTests.Support;
using Microsoft.Extensions.Options;

namespace Sunaryx.UnitTests.Application;

public class SettingsTests
{
    private static (SettingsService Service, InMemoryTelemetry Store, InMemorySettings Settings) Create()
    {
        var plant = TestPlants.Export();
        var store = new InMemoryTelemetry(plant);
        var settings = new InMemorySettings();
        var service = new SettingsService(settings, store, plant, Options.Create(new PlantOptions()), Options.Create(new BackupOptions()),
            TestPlants.Clock(TestPlants.Tehran(2026, 11, 17, 12)));
        return (service, store, settings);
    }

    [Fact]
    public async Task Until_something_is_saved_the_configuration_is_the_default()
    {
        var (service, _, _) = Create();

        var effective = await service.GetEffectiveAsync();

        Assert.Equal(5500, effective.Tariff.PricePerKwh);
        Assert.False(effective.Tariff.IsConfirmed);
        Assert.Equal(20, effective.Plant.Battery!.ReserveSocPct);
        Assert.Equal(1100, effective.OutageLoad.LoadW);
        Assert.Equal(OutageLoadSource.Default, effective.OutageLoadSource);
    }

    [Fact]
    public async Task Saved_settings_are_applied_to_the_plant_and_the_tariff()
    {
        var (service, _, _) = Create();
        var requested = (await service.GetAsync()) with
        {
            PlantName = "  Roof  ",
            ReserveSocPct = 35,
            Tariff = new TariffSettings { PricePerKwh = 6000, Currency = "IRT", IsConfirmed = true },
        };

        var result = await service.UpdateAsync(requested);
        var effective = await service.GetEffectiveAsync();

        Assert.True(result.Succeeded);
        Assert.Equal("Roof", effective.Plant.Name);
        Assert.Equal(35, effective.Plant.Battery!.ReserveSocPct);
        Assert.Equal(6000, effective.Tariff.PricePerKwh);
        Assert.True(effective.Tariff.IsConfirmed);
    }

    [Fact]
    public async Task Out_of_range_values_are_rejected_with_the_field_names_and_nothing_is_saved()
    {
        var (service, _, store) = Create();
        var bad = (await service.GetAsync()) with
        {
            ReserveSocPct = 95,
            Tariff = new TariffSettings { PricePerKwh = -1, Currency = "IRT" },
            OutageLoad = new OutageLoadSettings { ManualW = 5 },
            OutageSchedule = new OutageScheduleSettings { DurationMinutes = 0 },
        };

        var result = await service.UpdateAsync(bad);

        Assert.False(result.Succeeded);
        Assert.Contains("reserveSocPct", result.Errors.Keys);
        Assert.Contains("tariff.pricePerKwh", result.Errors.Keys);
        Assert.Contains("outageLoad.manualW", result.Errors.Keys);
        Assert.Contains("outageSchedule.durationMinutes", result.Errors.Keys);
        Assert.Null(store.Stored);
    }

    [Fact]
    public async Task The_telegram_link_cannot_be_changed_through_the_settings_form()
    {
        var (service, _, _) = Create();
        var requested = (await service.GetAsync()) with { Telegram = new TelegramSettings { Linked = true } };

        var result = await service.UpdateAsync(requested);

        Assert.False(result.Settings!.Telegram.Linked);
    }

    [Fact]
    public async Task Manual_outage_load_wins_over_what_past_outages_say()
    {
        var (service, store, settings) = Create();
        SeedOutages(store);
        await service.UpdateAsync((await service.GetAsync()) with { OutageLoad = new OutageLoadSettings { Auto = false, ManualW = 900 } });

        var effective = await service.GetEffectiveAsync();

        Assert.Equal(900, effective.OutageLoad.LoadW);
        Assert.Equal(OutageLoadSource.Manual, effective.OutageLoadSource);
        Assert.NotNull(settings.Stored);
    }

    [Fact]
    public async Task Auto_outage_load_is_learned_from_the_outage_history()
    {
        var (service, store, _) = Create();
        SeedOutages(store);

        var effective = await service.GetEffectiveAsync();

        Assert.Equal(OutageLoadSource.Learned, effective.OutageLoadSource);
        Assert.Equal(1000, effective.OutageLoad.LoadW);   // 2 kWh over 2 h, three times
        Assert.Equal(3, effective.OutageLoad.SampleCount);
    }

    private static void SeedOutages(InMemoryTelemetry store)
    {
        var start = TestPlants.Tehran(2026, 11, 10, 16, 30);
        for (var i = 0; i < 3; i++)
        {
            var s = start.AddDays(i);
            store.Outages[s.ToUniversalTime()] = new Outage(s, s.AddHours(2), 2, 0, 80, 1100);
        }
    }
}
