var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    WebRootPath = Path.Combine(AppContext.BaseDirectory, "wwwroot")
});

var app = builder.Build();

app.UseDefaultFiles();
app.UseStaticFiles();

app.Run();
