using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace PrintBridgeConnect;

public sealed record ConnectEnrollment(
    string EmployeeName,
    string ServerUrl,
    string DeviceId,
    string DeviceToken,
    DateTimeOffset EnrolledAtUtc);

public static class EnrollmentStore
{
    public static string DefaultConfigPath => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "PrintBridgeConnect",
        "enrollment.dat");

    public static void Save(ConnectEnrollment enrollment, string? path = null)
    {
        string target = path ?? DefaultConfigPath;
        Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        byte[] jsonBytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(enrollment));
        byte[] stored = OperatingSystem.IsWindows()
            ? ProtectedData.Protect(jsonBytes, null, DataProtectionScope.CurrentUser)
            : jsonBytes;
        File.WriteAllBytes(target, stored);
    }

    public static ConnectEnrollment? Load(string? path = null)
    {
        string target = path ?? DefaultConfigPath;
        if (!File.Exists(target)) return null;
        byte[] stored = File.ReadAllBytes(target);
        byte[] jsonBytes = OperatingSystem.IsWindows()
            ? ProtectedData.Unprotect(stored, null, DataProtectionScope.CurrentUser)
            : stored;
        return JsonSerializer.Deserialize<ConnectEnrollment>(jsonBytes);
    }
}
