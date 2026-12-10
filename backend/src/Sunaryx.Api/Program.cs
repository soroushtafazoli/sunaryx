using Sunaryx.Api;
using Sunaryx.Api.Endpoints;
using Sunaryx.Api.Hubs;
using Sunaryx.Application;
using Sunaryx.Application.Abstractions;
using Sunaryx.Infrastructure;
using Sunaryx.Infrastructure.Storage;
using Microsoft.AspNetCore.OpenApi;

var builder = WebApplication.CreateBuilder(args);

builder.Services
    .AddSunaryxApplication(builder.Configuration)
    .AddSunaryxInfrastructure(builder.Configuration);

builder.Services.ConfigureHttpJsonOptions(o => ApiJson.Configure(o.SerializerOptions));
builder.Services.AddSignalR().AddJsonProtocol(o => ApiJson.Configure(o.PayloadSerializerOptions));
builder.Services.AddSingleton<ILiveNotifier, SignalRLiveNotifier>();   // replaces the no-op notifier: new snapshots go to the browsers
builder.Services.AddProblemDetails();
builder.Services.AddOpenApi(o => o.AddDocumentTransformer((document, _, _) =>
{
    document.Info.Title = "Sunaryx API";
    document.Info.Version = "v1";
    document.Info.Description =
        "Home solar monitoring. Units: W, kWh, %. Battery power > 0 = charging, grid power > 0 = exporting (selling). "
        + "Days are plant-local (Asia/Tehran); instants carry their UTC offset. Gaps in the data stay gaps — they are never interpolated or zero-filled. "
        + "Live updates: SignalR hub at /hubs/live sends a `snapshot` event (same JSON as GET /api/v1/live) on connect and whenever a new snapshot is stored.";
    return Task.CompletedTask;
}));
builder.Services.AddHealthChecks().AddSunaryxDatabaseCheck();

var corsOrigins = builder.Configuration.GetSection("Sunaryx:Cors:Origins").Get<string[]>() ?? [];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(corsOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

var app = builder.Build();

app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseCors();

// API docs: always in Development, elsewhere only when Sunaryx:Api:ExposeDocs is true (the public demo turns it on)
if (app.Environment.IsDevelopment() || app.Configuration.GetValue<bool>("Sunaryx:Api:ExposeDocs"))
{
    app.MapOpenApi();   // /openapi/v1.json
    app.UseSwaggerUI(o =>
    {
        o.SwaggerEndpoint("/openapi/v1.json", "Sunaryx API v1");
        o.RoutePrefix = "swagger";   // /swagger
        o.DocumentTitle = "Sunaryx API";
    });
}

app.MapHealthChecks("/health");
app.MapHub<LiveHub>(LiveHub.Path);

var api = app.MapGroup("/api/v1");
api.MapGroup("").WithTags("Live").MapLiveEndpoints();
api.MapGroup("").WithTags("History").MapHistoryEndpoints();
api.MapGroup("").WithTags("Backup & outages").MapBackupEndpoints();
api.MapGroup("").WithTags("Devices & alarms").MapDeviceEndpoints();
api.MapGroup("").WithTags("Settings").MapSettingsEndpoints();

await app.RunAsync().ConfigureAwait(false);

/// <summary>Entry point; public so the integration tests can host it with WebApplicationFactory.</summary>
public partial class Program;
