using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Sunaryx.Infrastructure.Storage.Migrations
{
    /// <inheritdoc />
    public partial class InitialCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // TimescaleDB (ADR 0003). Needs a role that may create extensions (the docker image's POSTGRES_USER is one).
            migrationBuilder.Sql("CREATE EXTENSION IF NOT EXISTS timescaledb;");

            migrationBuilder.CreateTable(
                name: "alarms",
                columns: table => new
                {
                    source = table.Column<string>(type: "text", nullable: false),
                    id = table.Column<string>(type: "text", nullable: false),
                    device_id = table.Column<string>(type: "text", nullable: false),
                    code = table.Column<string>(type: "text", nullable: false),
                    message = table.Column<string>(type: "text", nullable: false),
                    severity = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    started_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ended_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    acknowledged_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_alarms", x => new { x.source, x.id });
                });

            migrationBuilder.CreateTable(
                name: "devices",
                columns: table => new
                {
                    source = table.Column<string>(type: "text", nullable: false),
                    id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    model = table.Column<string>(type: "text", nullable: false),
                    firmware_version = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    last_seen_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    signal_strength_pct = table.Column<int>(type: "integer", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_devices", x => new { x.source, x.id });
                });

            migrationBuilder.CreateTable(
                name: "energy_days",
                columns: table => new
                {
                    date = table.Column<DateOnly>(type: "date", nullable: false),
                    source = table.Column<string>(type: "text", nullable: false),
                    missing = table.Column<bool>(type: "boolean", nullable: false),
                    production_kwh = table.Column<double>(type: "double precision", nullable: true),
                    export_kwh = table.Column<double>(type: "double precision", nullable: true),
                    import_kwh = table.Column<double>(type: "double precision", nullable: true),
                    consumption_kwh = table.Column<double>(type: "double precision", nullable: true),
                    charge_kwh = table.Column<double>(type: "double precision", nullable: true),
                    discharge_kwh = table.Column<double>(type: "double precision", nullable: true),
                    pv1_kwh = table.Column<double>(type: "double precision", nullable: true),
                    pv2_kwh = table.Column<double>(type: "double precision", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_energy_days", x => new { x.date, x.source });
                    table.CheckConstraint("ck_energy_days_missing_means_no_totals", "(missing AND production_kwh IS NULL AND export_kwh IS NULL AND import_kwh IS NULL AND consumption_kwh IS NULL AND charge_kwh IS NULL AND discharge_kwh IS NULL AND pv1_kwh IS NULL AND pv2_kwh IS NULL) OR (NOT missing AND production_kwh IS NOT NULL AND export_kwh IS NOT NULL AND import_kwh IS NOT NULL AND consumption_kwh IS NOT NULL AND charge_kwh IS NOT NULL AND discharge_kwh IS NOT NULL)");
                });

            migrationBuilder.CreateTable(
                name: "live_snapshots",
                columns: table => new
                {
                    source = table.Column<string>(type: "text", nullable: false),
                    observed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    snapshot = table.Column<string>(type: "jsonb", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_live_snapshots", x => x.source);
                });

            migrationBuilder.CreateTable(
                name: "outages",
                columns: table => new
                {
                    source = table.Column<string>(type: "text", nullable: false),
                    start_ts = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    end_ts = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    battery_kwh = table.Column<double>(type: "double precision", nullable: false),
                    solar_kwh = table.Column<double>(type: "double precision", nullable: false),
                    min_soc_pct = table.Column<double>(type: "double precision", nullable: true),
                    peak_load_w = table.Column<double>(type: "double precision", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_outages", x => new { x.source, x.start_ts });
                });

            migrationBuilder.CreateTable(
                name: "power_frames",
                columns: table => new
                {
                    ts = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    source = table.Column<string>(type: "text", nullable: false),
                    pv_w = table.Column<double>(type: "double precision", nullable: false),
                    pv1_w = table.Column<double>(type: "double precision", nullable: true),
                    pv2_w = table.Column<double>(type: "double precision", nullable: true),
                    load_w = table.Column<double>(type: "double precision", nullable: false),
                    battery_w = table.Column<double>(type: "double precision", nullable: false),
                    grid_w = table.Column<double>(type: "double precision", nullable: false),
                    soc_pct = table.Column<double>(type: "double precision", nullable: true),
                    grid_state = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_power_frames", x => new { x.ts, x.source });
                });

            migrationBuilder.CreateTable(
                name: "readings",
                columns: table => new
                {
                    ts = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    source = table.Column<string>(type: "text", nullable: false),
                    metric = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    value = table.Column<double>(type: "double precision", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_readings", x => new { x.ts, x.source, x.metric });
                });

            migrationBuilder.CreateTable(
                name: "settings",
                columns: table => new
                {
                    key = table.Column<string>(type: "text", nullable: false),
                    value = table.Column<string>(type: "jsonb", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_settings", x => x.key);
                });

            migrationBuilder.CreateIndex(
                name: "IX_alarms_source_started_at",
                table: "alarms",
                columns: new[] { "source", "started_at" });

            migrationBuilder.CreateIndex(
                name: "IX_outages_source_end_ts",
                table: "outages",
                columns: new[] { "source", "end_ts" });

            // Time-series tables become hypertables (EF cannot express this). One chunk per 30 days: ~9k frames each.
            migrationBuilder.Sql("SELECT create_hypertable('power_frames', 'ts', chunk_time_interval => INTERVAL '30 days');");
            migrationBuilder.Sql("SELECT create_hypertable('readings', 'ts', chunk_time_interval => INTERVAL '30 days');");

            // Compress chunks older than 30 days; segmenting by source keeps a source's rows together (ADR 0003).
            migrationBuilder.Sql(@"ALTER TABLE power_frames SET (timescaledb.compress, timescaledb.compress_segmentby = 'source', timescaledb.compress_orderby = 'ts DESC');");
            migrationBuilder.Sql("SELECT add_compression_policy('power_frames', INTERVAL '30 days');");
            migrationBuilder.Sql(@"ALTER TABLE readings SET (timescaledb.compress, timescaledb.compress_segmentby = 'source, metric', timescaledb.compress_orderby = 'ts DESC');");
            migrationBuilder.Sql("SELECT add_compression_policy('readings', INTERVAL '30 days');");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "alarms");

            migrationBuilder.DropTable(
                name: "devices");

            migrationBuilder.DropTable(
                name: "energy_days");

            migrationBuilder.DropTable(
                name: "live_snapshots");

            migrationBuilder.DropTable(
                name: "outages");

            migrationBuilder.DropTable(
                name: "power_frames");

            migrationBuilder.DropTable(
                name: "readings");

            migrationBuilder.DropTable(
                name: "settings");
        }
    }
}
