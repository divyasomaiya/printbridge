namespace PrintBridgeConnect;

public static class Program
{
    public static async Task<int> Main(string[] args)
    {
        Console.WriteLine("PrintBridge Connect by DTC — Local IPP POC");
        await using var server = new IppServer(new MockCloudJobSubmitter());
        server.Start();
        Console.WriteLine($"Listening on {server.EndpointUrl}");
        if (args.Contains("--smoke"))
        {
            return 0;
        }
        await Task.Delay(Timeout.Infinite);
        return 0;
    }
}
