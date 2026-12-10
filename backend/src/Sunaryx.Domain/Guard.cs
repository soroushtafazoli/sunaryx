namespace Sunaryx.Domain;

/// <summary>Small argument checks used by the domain records.</summary>
internal static class Guard
{
    public static double Positive(double value, string name) =>
        value > 0 && double.IsFinite(value) ? value : throw new ArgumentOutOfRangeException(name, value, "Must be a positive number.");

    public static double NonNegative(double value, string name) =>
        value >= 0 && double.IsFinite(value) ? value : throw new ArgumentOutOfRangeException(name, value, "Must be zero or positive.");

    public static double InRange(double value, double min, double max, string name) =>
        value >= min && value <= max ? value : throw new ArgumentOutOfRangeException(name, value, $"Must be between {min} and {max}.");

    public static string NotBlank(string value, string name) =>
        !string.IsNullOrWhiteSpace(value) ? value : throw new ArgumentException("Must not be empty.", name);
}
