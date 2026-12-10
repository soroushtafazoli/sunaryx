using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;

namespace Sunaryx.Infrastructure.Storage;

/// <summary>
/// The Sunaryx database (PostgreSQL + TimescaleDB, ADR 0003). Used for plain table reads and the schema (migrations);
/// the high-volume upserts are hand-written SQL in <see cref="TelemetryRepository"/>. The hypertables and the
/// compression policy are created in the migration, which EF cannot express.
/// </summary>
internal sealed class SunaryxDbContext(DbContextOptions<SunaryxDbContext> options) : DbContext(options)
{
    public DbSet<PowerFrameRow> PowerFrames => Set<PowerFrameRow>();
    public DbSet<EnergyDayRow> EnergyDays => Set<EnergyDayRow>();
    public DbSet<ReadingRow> Readings => Set<ReadingRow>();
    public DbSet<OutageRow> Outages => Set<OutageRow>();
    public DbSet<AlarmRow> Alarms => Set<AlarmRow>();
    public DbSet<DeviceRow> Devices => Set<DeviceRow>();
    public DbSet<SettingRow> Settings => Set<SettingRow>();
    public DbSet<LiveSnapshotRow> LiveSnapshots => Set<LiveSnapshotRow>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);

        modelBuilder.Entity<PowerFrameRow>(e =>
        {
            e.ToTable("power_frames");
            e.HasKey(x => new { x.Ts, x.Source });
            e.Property(x => x.GridState).HasConversion<string>().HasMaxLength(16);
        });

        modelBuilder.Entity<EnergyDayRow>(e =>
        {
            e.ToTable("energy_days", t => t.HasCheckConstraint(
                "ck_energy_days_missing_means_no_totals",
                "(missing AND production_kwh IS NULL AND export_kwh IS NULL AND import_kwh IS NULL AND consumption_kwh IS NULL "
                + "AND charge_kwh IS NULL AND discharge_kwh IS NULL AND pv1_kwh IS NULL AND pv2_kwh IS NULL) "
                + "OR (NOT missing AND production_kwh IS NOT NULL AND export_kwh IS NOT NULL AND import_kwh IS NOT NULL "
                + "AND consumption_kwh IS NOT NULL AND charge_kwh IS NOT NULL AND discharge_kwh IS NOT NULL)"));
            e.HasKey(x => new { x.Date, x.Source });
        });

        modelBuilder.Entity<ReadingRow>(e =>
        {
            e.ToTable("readings");
            e.HasKey(x => new { x.Ts, x.Source, x.Metric });
            e.Property(x => x.Metric).HasConversion<string>().HasMaxLength(32);
        });

        modelBuilder.Entity<OutageRow>(e =>
        {
            e.ToTable("outages");
            e.HasKey(x => new { x.Source, x.StartTs });
            e.HasIndex(x => new { x.Source, x.EndTs });
        });

        modelBuilder.Entity<AlarmRow>(e =>
        {
            e.ToTable("alarms");
            e.HasKey(x => new { x.Source, x.Id });
            e.HasIndex(x => new { x.Source, x.StartedAt });
            e.Property(x => x.Severity).HasConversion<string>().HasMaxLength(16);
        });

        modelBuilder.Entity<DeviceRow>(e =>
        {
            e.ToTable("devices");
            e.HasKey(x => new { x.Source, x.Id });
            e.Property(x => x.Kind).HasConversion<string>().HasMaxLength(16);
            e.Property(x => x.Status).HasConversion<string>().HasMaxLength(16);
        });

        modelBuilder.Entity<SettingRow>(e =>
        {
            e.ToTable("settings");
            e.HasKey(x => x.Key);
            e.Property(x => x.Value).HasColumnType("jsonb");
        });

        modelBuilder.Entity<LiveSnapshotRow>(e =>
        {
            e.ToTable("live_snapshots");
            e.HasKey(x => x.Source);
            e.Property(x => x.Snapshot).HasColumnType("jsonb");
        });

        UseSnakeCaseColumns(modelBuilder);
    }

    private static void UseSnakeCaseColumns(ModelBuilder modelBuilder)
    {
        foreach (var entity in modelBuilder.Model.GetEntityTypes())
        {
            foreach (var property in entity.GetProperties())
            {
                property.SetColumnName(ToSnakeCase(property.Name));
            }
        }
    }

    /// <summary><c>Pv1W</c> → <c>pv1_w</c>, <c>SocPct</c> → <c>soc_pct</c>.</summary>
    internal static string ToSnakeCase(string name)
    {
        var sb = new StringBuilder(name.Length + 4);
        for (var i = 0; i < name.Length; i++)
        {
            var c = name[i];
            if (char.IsUpper(c) && i > 0 && (char.IsLower(name[i - 1]) || char.IsDigit(name[i - 1])))
            {
                sb.Append('_');
            }

            sb.Append(char.ToLowerInvariant(c));
        }

        return sb.ToString();
    }
}
