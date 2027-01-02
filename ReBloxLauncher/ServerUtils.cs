using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Threading;
using System.Net;
using System.Net.Sockets;
using System.Net.NetworkInformation;
using System.Globalization;
using System.Windows.Forms;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Diagnostics;

namespace ReBloxLauncher
{
    public class ServerUtils
    {
        static string datafolder = Path.GetDirectoryName(Application.ExecutablePath) + @"\data";
        static UdpClient serverUdpClient;
        static readonly UdpClient clientUdpClient = new UdpClient();
        static TcpListener tcpListener;
        static bool serverOn = false;
        static bool serverComOn = false;
        static readonly object syncLock = new object();
        static readonly List<IPAddress> bannedIPs = new List<IPAddress>();
        static readonly object banLock = new object();
        public static int rccrenderer = 0;
        static int listGeneration;
        static Random random = new Random();
        static readonly object syncLock2 = new object();
        //ReBlox-specific server utils

        static bool IsBanned(IPAddress ip)
        {
            lock (banLock) return bannedIPs.Contains(ip);
        }

        static void BanIP(IPAddress ip, int ms = 10000)
        {
            if (ms != 0)
            {
                lock (banLock) bannedIPs.Add(ip);

                if (ms > -1)
                {
                    Task.Delay(ms).ContinueWith(_ =>
                    {
                        lock (banLock) bannedIPs.Remove(ip);
                    });
                }
            }
        }
        public static string GenerateUUID()
        {
            lock (syncLock)
            {
                return Guid.NewGuid().ToString();
            }
        }

        public static int RandomNumber(int min, int max)
        {
            lock (syncLock2)
            {
                return random.Next(min, max);
            }
        }

        public static double RandomDouble()
        {
            lock (syncLock2)
            {
                return random.NextDouble();
            }
        }

        public static UdpClient GetClient(int clientType)
        {
            if (clientType == 0)
            {
                return clientUdpClient;
            }
            else if (clientType == 1)
            {
                return serverUdpClient;
            }
            else
            {
                return null;
            }
        }

        //Compression
        public static byte[] GzipCompress(byte[] bytes)
        {
            using (MemoryStream stream = new MemoryStream())
            {
                using (GZipStream gzipStream = new GZipStream(stream, CompressionLevel.Optimal))
                {
                    using (BufferedStream bufferedStream = new BufferedStream(gzipStream))
                    {
                        bufferedStream.Write(bytes, 0, bytes.Length);
                    }
                }
                return stream.ToArray();
            }
        }

        public static byte[] GzipDecompress(byte[] bytes)
        {
            using (MemoryStream stream = new MemoryStream(bytes))
            {
                using (MemoryStream outputStream = new MemoryStream())
                {
                    using (GZipStream gzipStream = new GZipStream(stream, CompressionMode.Decompress))
                    {
                        using (BufferedStream bufferedStream = new BufferedStream(gzipStream))
                        {
                            bufferedStream.CopyTo(outputStream);
                        }
                    }
                    return outputStream.ToArray();
                }
            }
        }

        //Hashing
        private static byte[] HashAndSignBytes(byte[] DataToSign, RSAParameters Key)
        {
            try
            {
                using (RSACryptoServiceProvider RSAalg = new RSACryptoServiceProvider())
                {
                    RSAalg.ImportParameters(Key);

                    return RSAalg.SignData(DataToSign, SHA1.Create());
                }
            }
            catch (CryptographicException e)
            {
                TelemetryHandler.LogText(2, "Something went wrong while trying to hash and sign the data! Please look in the details below:\r\n" + e, "Crypto");
                return null;
            }
        }

        //Server Functions (continues after Data Protection)

        //authentication is also claudes plan
        static byte[] authSecret;

        public static string CreateAuthSecret()
        {
            authSecret = new byte[32];
            using (RandomNumberGenerator rng = RandomNumberGenerator.Create()) rng.GetBytes(authSecret);
            return Convert.ToBase64String(authSecret);
        }

        static bool FixedEquals(byte[] a, byte[] b)
        {
            if (a.Length != b.Length) return false;
            int diff = 0;
            for (int i = 0; i < a.Length; i++) diff |= a[i] ^ b[i];
            return diff == 0;
        }

        static bool Authenticate(NetworkStream stream)
        {
            if (authSecret == null) return false;

            byte[] nonce = new byte[32];
            using (RandomNumberGenerator rng = RandomNumberGenerator.Create()) rng.GetBytes(nonce);
            stream.Write(nonce, 0, nonce.Length);

            byte[] reply = new byte[32];
            int got = 0;
            while (got < reply.Length)
            {
                int n = stream.Read(reply, got, reply.Length - got);
                if (n == 0) return false;
                got += n;
            }

            byte[] expected;
            using (HMACSHA256 h = new HMACSHA256(authSecret)) expected = h.ComputeHash(nonce);
            return FixedEquals(expected, reply);
        }

        public static void SetDataFolder(string datafolderNew)
        {
            if (Directory.Exists(datafolderNew))
            {
                datafolder = datafolderNew;
            }
        }

        public static void SetupJoinScriptEx(string ipaddr, int port, long userId, string username, ulong placeid, string membership, bool isTeleport = false, bool usesNewAvatarAPI = false, bool is2020joinScript = false) // doesn't support 2020 joinscripts yet
        {
            if (Directory.Exists(datafolder + @"\tools\RobloxAssetFixer"))
            {
                TelemetryHandler.LogText(0, "Generating joinscript for " + Properties.Settings.Default.lastselectedversion, "ServerUtils");
                string waitingForCharacterGuid = GenerateUUID().ToLower();
                string sessionId = GenerateUUID().ToLower();
                if (File.Exists(datafolder + @"\tools\RobloxAssetFixer\joinscript.txt")) File.Delete(datafolder + @"\tools\RobloxAssetFixer\joinscript.txt");
                using (RSACryptoServiceProvider RSA = new RSACryptoServiceProvider())
                {
                    if ((is2020joinScript == false && File.Exists(datafolder + @"\keys\private.txt") == true) || (is2020joinScript == true && File.Exists(datafolder + @"\keys\privateRBXSIG2.txt")))
                    {
                        string currentUTCDate = DateTime.UtcNow.ToString("G", CultureInfo.GetCultureInfo("en-US"));

                        string signature1Raw = "";
                        string signature2Raw = "";

                        if (is2020joinScript)
                        {
                            RSA.ImportCspBlob(Convert.FromBase64String(File.ReadAllText(datafolder + @"\keys\privateRBXSIG2.txt")));
                            signature1Raw = userId + "\n" + (username != string.Empty ? username : Properties.Settings.Default.username) + "\n0\nTest\n" + currentUTCDate;
                            signature2Raw = userId + "\nTest\n" + currentUTCDate;
                        }
                        else
                        {
                            RSA.ImportCspBlob(Convert.FromBase64String(File.ReadAllText(datafolder + @"\keys\private.txt")));
                            signature1Raw = userId + "\n" + (username != string.Empty ? username : Properties.Settings.Default.username) + "\n" + (usesNewAvatarAPI ? "http://api.reblox.zip/v1.1/avatar-fetch/?placeId=" + placeid + "&userId=" + userId : "http://assetgame.reblox.zip/Asset/CharacterFetch.ashx?userId=" + userId + @"&placeId=" + placeid) + "\nTest\n" + currentUTCDate;
                            signature2Raw = userId + "\nTest\n" + currentUTCDate;
                        }

                        byte[] signedSignature1 = RSA.SignData(Encoding.UTF8.GetBytes(signature1Raw), SHA1.Create());
                        byte[] signedSignature2 = RSA.SignData(Encoding.UTF8.GetBytes(signature2Raw), SHA1.Create());

                        using (StreamWriter writer = File.AppendText(datafolder + @"\tools\RobloxAssetFixer\joinscript.txt"))
                        {
                            if (is2020joinScript)
                            {
                                writer.Write("{\"ClientPort\":0,\"MachineAddress\":\"" + ipaddr + "\",\"ServerPort\":" + port.ToString() + ",\"PingUrl\":\"\",\"PingInterval\":120,\"UserName\":\"" + (username != string.Empty ? username : Properties.Settings.Default.username) + "\",\"SeleniumTestMode\":false,\"UserId\":" + userId + ",\"RobloxLocale\":\"en_us\",\"GameLocale\":\"en_us\",\"SuperSafeChat\":" + (userId < 1 || !Properties.Settings.Default.AccountOver13).ToString().ToLower() + ",\"CharacterAppearance\":\"https://api.roblox.com/v1.1/avatar-fetch/?placeId=" + placeid + "&userId=" + userId + "\",\"ClientTicket\":\"" + currentUTCDate + @";" + Convert.ToBase64String(signedSignature1) + @";" + Convert.ToBase64String(signedSignature2) + ";2\",\"GameId\":\"00000000-0000-0000-0000-000000000000\",\"PlaceId\":" + placeid + ",\"BaseUrl\":\"http://assetgame.reblox.zip/\",\"ChatStyle\":\"" + Properties.Settings.Default.ChatStyle + "\",\"CreatorId\":1,\"CreatorTypeEnum\":\"User\",\"MembershipType\":\"" + (userId < 1 ? "None" : Properties.Settings.Default.Membership).Replace(" ", "") + "\",\"AccountAge\":365,\"CookieStoreFirstTimePlayKey\":\"rbx_evt_ftp\",\"CookieStoreFiveMinutePlayKey\":\"rbx_evt_fmp\",\"CookieStoreEnabled\":true,\"IsUnknownOrUnder13\":" + (userId < 1 || !Properties.Settings.Default.AccountOver13).ToString().ToLower() + ",\"GameChatType\":\"" + (userId < 1 ? "NoOne" : "AllUsers") + "\",\"SessionId\":\"{\\\"SessionId\\\":\\\"" + sessionId + "\\\",\\\"GameId\\\":\\\"00000000-0000-0000-0000-000000000000\\\",\\\"PlaceId\\\":" + placeid + ",\\\"ClientIpAddress\\\":\\\"207.241.225.226\\\",\\\"PlatformTypeId\\\":5,\\\"SessionStarted\\\":\\\"" + DateTime.UtcNow.ToString("O") + "\\\",\\\"BrowserTrackerId\\\":0,\\\"PartyId\\\":null,\\\"Age\\\":null,\\\"Latitude\\\":37.751,\\\"Longitude\\\":-97.822,\\\"CountryId\\\":1,\\\"PolicyCountryId\\\":null,\\\"LanguageId\\\":null,\\\"BlockedPlayerIds\\\":null,\\\"JoinType\\\":\\\"Unknown\\\",\\\"PlaySessionFlags\\\":0,\\\"MatchmakingDecisionId\\\":null}\",\"AnalyticsSessionId\":\"ea3b5165-d873-408f-844f-069125f5a2b5\",\"DataCenterId\":69420,\"UniverseId\":2,\"FollowUserId\":0,\"characterAppearanceId\":0,\"CountryCode\":\"US\"}");
                            }
                            else
                            {
                                writer.Write(@"{""ClientPort"":0,""MachineAddress"":""" + ipaddr + @""",""ServerPort"":" + port.ToString() + @",""PingUrl"":"""",""PingInterval"":120,""UserName"":""" + (username != string.Empty ? username : Properties.Settings.Default.username) + @""",""SeleniumTestMode"":false,""UserId"":" + userId + @",""SuperSafeChat"":" + (userId < 1 || !Properties.Settings.Default.AccountOver13).ToString().ToLower() + @",""CharacterAppearance"":""" + (usesNewAvatarAPI ? "http://api.reblox.zip/v1.1/avatar-fetch/?placeId=" + placeid + "&userId=" + userId : "http://assetgame.reblox.zip/Asset/CharacterFetch.ashx?userId=" + userId + @"&placeId=" + placeid) + @""",""ClientTicket"":""" + currentUTCDate + @";" + Convert.ToBase64String(signedSignature1) + @";" + Convert.ToBase64String(signedSignature2) + @""",""GameId"":""00000000-0000-0000-0000-000000000000"",""PlaceId"":" + placeid + @",""MeasurementUrl"":"""",""WaitingForCharacterGuid"":""" + waitingForCharacterGuid + @""",""BaseUrl"":""http://www.reblox.zip/"",""ChatStyle"":""" + Properties.Settings.Default.ChatStyle + @""",""VendorId"":0,""ScreenShotInfo"":"""",""VideoInfo"":""<?xml version=\""1.0\""?><entry xmlns=\""http://www.w3.org/2005/Atom\"" xmlns:media=\""http://search.yahoo.com/mrss/\"" xmlns:yt=\""http://gdata.youtube.com/schemas/2007\""><media:group><media:title type=\""plain\""><![CDATA[ROBLOX Place]]></media:title><media:description type=\""plain\""><![CDATA[ For more games visit http://www.roblox.com]]></media:description><media:category scheme=\""http://gdata.youtube.com/schemas/2007/categories.cat\"">Games</media:category><media:keywords>ROBLOX, video, free game, online virtual world</media:keywords></media:group></entry>"",""CreatorId"":1,""CreatorTypeEnum"":""User"",""MembershipType"":""" + (userId < 1 ? "None" : Properties.Settings.Default.Membership).Replace(" ", "") + @""",""AccountAge"":365,""CookieStoreFirstTimePlayKey"":""rbx_evt_ftp"",""CookieStoreFiveMinutePlayKey"":""rbx_evt_fmp"",""CookieStoreEnabled"":true,""IsRobloxPlace"":false,""GenerateTeleportJoin"":false,""IsUnknownOrUnder13"":" + (userId < 1 || !Properties.Settings.Default.AccountOver13).ToString().ToLower() + @",""GameChatType"":""" + (userId < 1 ? "NoOne" : "AllUsers") + @""",""SessionId"":""" + sessionId + @"|00000000-0000-0000-0000-000000000000|0|www.reblox.zip|0|" + DateTime.UtcNow.ToString("O") + @"|0|null|null|null|null"",""DataCenterId"":0,""UniverseId"":2,""BrowserTrackerId"":0,""UsePortraitMode"":false,""FollowUserId"":0,""characterAppearanceId"":0}");
                            }
                        }
                    }
                    else
                    {
                        using (StreamWriter writer = File.AppendText(datafolder + @"\tools\RobloxAssetFixer\joinscript.txt"))
                        {
                            writer.Write(@"{""ClientPort"":0,""MachineAddress"":""" + (ipaddr == string.Empty ? "127.0.0.1" : ipaddr) + @""",""ServerPort"":" + (port > 0 ? port : 53640) + @",""PingUrl"":"""",""PingInterval"":120,""UserName"":""" + (username != string.Empty ? username : Properties.Settings.Default.username) + @""",""SeleniumTestMode"":false,""UserId"":" + userId + @",""SuperSafeChat"":" + (!Properties.Settings.Default.AccountOver13).ToString().ToLower() + @",""CharacterAppearance"":""" + (usesNewAvatarAPI ? "http://api.reblox.zip/v1.1/avatar-fetch/?placeId=" + placeid + "&userId=" + userId : "http://assetgame.reblox.zip/Asset/CharacterFetch.ashx?userId=" + userId + "&placeId=" + placeid) + @""",""ClientTicket"":""" + DateTime.UtcNow.ToString("G") + @";h0eeFX/hZrNHXjP01PeaXT8dA8yVZbGKSMR6omd818fXJwuc/RceXUA8EJwdlfn7IWDfqjF2e22EhFyPXhucHqxQjY3GQd+zPAfS7KfQzItRVIFnjXbfWEGPKKFFEP4QcTs9Q141sd3G83ye9ZdGbOXPjy9VwpdvEnFToarYX7Q=;TCtJG0d2d0pFaHYnHDzJQttKfZlZyHZmcRtUNcy9vyivgiwQtB/illTbHvaUc/9w+oy8XRi+giLEvwuRmRttGKKnpA5Qt7dwCyXz2UIzt5/8TSJYqIKT99iPjBg0/PQFmguI7LoSk1KfElEDwzCWGT3tryAiT7S7a1SjInteSAU="",""GameId"":""00000000-0000-0000-0000-000000000000"",""PlaceId"":" + placeid + @",""MeasurementUrl"":"""",""WaitingForCharacterGuid"":""" + waitingForCharacterGuid + @""",""BaseUrl"":""http://www.reblox.zip/"",""ChatStyle"":""" + Properties.Settings.Default.ChatStyle + @""",""VendorId"":0,""ScreenShotInfo"":"""",""VideoInfo"":""<?xml version=\""1.0\""?><entry xmlns=\""http://www.w3.org/2005/Atom\"" xmlns:media=\""http://search.yahoo.com/mrss/\"" xmlns:yt=\""http://gdata.youtube.com/schemas/2007\""><media:group><media:title type=\""plain\""><![CDATA[ROBLOX Place]]></media:title><media:description type=\""plain\""><![CDATA[ For more games visit http://www.roblox.com]]></media:description><media:category scheme=\""http://gdata.youtube.com/schemas/2007/categories.cat\"">Games</media:category><media:keywords>ROBLOX, video, free game, online virtual world</media:keywords></media:group></entry>"",""CreatorId"":1,""CreatorTypeEnum"":""User"",""MembershipType"":""" + (membership != "" ? membership : Properties.Settings.Default.Membership.Replace(" ", "")) + @""",""AccountAge"":365,""CookieStoreFirstTimePlayKey"":""rbx_evt_ftp"",""CookieStoreFiveMinutePlayKey"":""rbx_evt_fmp"",""CookieStoreEnabled"":true,""IsRobloxPlace"":false,""GenerateTeleportJoin"":" + isTeleport.ToString().ToLower() + @",""IsUnknownOrUnder13"":" + (!Properties.Settings.Default.AccountOver13).ToString().ToLower() + @",""GameChatType"":""" + (userId < 1 ? "NoOne" : "AllUsers") + @""",""SessionId"":""" + sessionId + @"|00000000-0000-0000-0000-000000000000|0|www.reblox.zip|0|" + DateTime.UtcNow.ToString("O") + @"|0|null|null|null|null"",""DataCenterId"":0,""UniverseId"":2,""BrowserTrackerId"":0,""UsePortraitMode"":false,""FollowUserId"":0,""characterAppearanceId"":0}");
                        }
                    }
                }

            }
            else
            {
                throw new DirectoryNotFoundException("It looks like the RobloxAssetFixer directory is missing, please reinstall ReBlox or use the source version of RobloxAssetFixer.");
            }
        }

        //Data Protection
        public static byte[] CreateRandomEntropy()
        {
            byte[] entropy = new byte[16];

            new RNGCryptoServiceProvider().GetBytes(entropy);

            return entropy;
        }

        public static int EncryptDataToStream(byte[] Buffer, byte[] Entropy, DataProtectionScope Scope, Stream S)
        {
            if (Buffer == null)
                throw new ArgumentNullException(nameof(Buffer));
            if (Buffer.Length <= 0)
                throw new ArgumentException("The buffer length was 0.", nameof(Buffer));
            if (Entropy == null)
                throw new ArgumentNullException(nameof(Entropy));
            if (Entropy.Length <= 0)
                throw new ArgumentException("The entropy length was 0.", nameof(Entropy));
            if (S == null)
                throw new ArgumentNullException(nameof(S));

            int length = 0;

            byte[] encryptedData = ProtectedData.Protect(Buffer, Entropy, Scope);
            if (S.CanWrite && encryptedData != null)
            {
                S.Write(encryptedData, 0, encryptedData.Length);

                length = encryptedData.Length;
            }

            return length;
        }

        public static byte[] DecryptDataFromStream(byte[] Entropy, DataProtectionScope Scope, Stream S, int Length)
        {
            if (S == null)
                throw new ArgumentNullException(nameof(S));
            if (Length <= 0)
                throw new ArgumentException("The given length was 0.", nameof(Length));
            if (Entropy == null)
                throw new ArgumentNullException(nameof(Entropy));
            if (Entropy.Length <= 0)
                throw new ArgumentException("The entropy length was 0.", nameof(Entropy));

            byte[] inBuffer;
            byte[] outBuffer;

            if (S.CanRead)
            {
                using (MemoryStream ms = new MemoryStream())
                {
                    S.CopyTo(ms);
                    inBuffer = ms.ToArray();

                    outBuffer = ProtectedData.Unprotect(inBuffer, Entropy, Scope);
                }
            }
            else
            {
                throw new IOException("Could not read the stream.");
            }

            return outBuffer;
        }

        public static byte[] DecryptDataFromByteArray(byte[] Entropy, DataProtectionScope Scope, byte[] buffer)
        {
            if (buffer == null)
                throw new ArgumentNullException(nameof(buffer));
            if (buffer.Length <= 0)
                throw new ArgumentException("The buffer length was 0.", nameof(buffer));
            if (Entropy == null)
                throw new ArgumentNullException(nameof(Entropy));
            if (Entropy.Length <= 0)
                throw new ArgumentException("The entropy length was 0.", nameof(Entropy));


            return ProtectedData.Unprotect(buffer, Entropy, Scope);
        }
        private static bool CallTryParse(string stringToConvert, NumberStyles styles)
        {
            CultureInfo provider;

            if ((styles & NumberStyles.AllowCurrencySymbol) > 0)
                provider = new CultureInfo("en-US");
            else
                provider = CultureInfo.InvariantCulture;

            bool success = long.TryParse(stringToConvert, styles, provider, out long number);

            return success;
        }

        private static bool CallTryParseBool(string stringToConvert)
        {
            bool success = bool.TryParse(stringToConvert, out bool result);

            return success;
        }

        public static string getTimestamp(DateTime value)
        {
            return value.ToString("yyyyMMddHHmmss");
        }

        public static bool checkPortTcp(int port)
        {
            IPGlobalProperties ipGlobalProperties = IPGlobalProperties.GetIPGlobalProperties();
            IPEndPoint[] tcpComInfoArray = ipGlobalProperties.GetActiveTcpListeners();

            return tcpComInfoArray.Any(endpoint => endpoint.Port == port);
        }

        public static bool checkPortUdp(int port)
        {
            IPGlobalProperties ipGlobalProperties = IPGlobalProperties.GetIPGlobalProperties();
            IPEndPoint[] udpComInfoArray = ipGlobalProperties.GetActiveUdpListeners();

            return udpComInfoArray.Any(endpoint => endpoint.Port == port);
        }

        public static void WriteIntToByteArray(byte[] data, int startIndex, int bytes, bool littleEndian, uint value)
        {
            int lastByte = bytes - 1;
            if (data.Length < startIndex + bytes)
                throw new ArgumentOutOfRangeException("startIndex", "Data array is too small to write a " + bytes + "-byte value at offset " + startIndex + ".");
            for (int index = 0; index < bytes; index++)
            {
                int offs = startIndex + (littleEndian ? index : lastByte - index);
                data[offs] = (byte)(value >> (8 * index) & 0xFF);
            }
        }

        public static uint ReadIntFromByteArray(byte[] data, int startIndex, int bytes, bool littleEndian)
        {
            int lastByte = bytes - 1;
            if (data.Length < startIndex + bytes)
                throw new ArgumentOutOfRangeException("startIndex", "Data array is too small to read a " + bytes + "-byte value at offset " + startIndex + ".");
            uint value = 0;
            for (int index = 0; index < bytes; index++)
            {
                int offs = startIndex + (littleEndian ? index : lastByte - index);
                value += (uint)(data[offs] << (8 * index));
            }
            return value;
        }

        public static bool PortOpen(int port, int timeoutMs = 300)
        {
            try
            {
                using (TcpClient c = new TcpClient())
                {
                    IAsyncResult r = c.BeginConnect(IPAddress.Loopback, port, null, null);
                    if (!r.AsyncWaitHandle.WaitOne(timeoutMs)) return false;
                    c.EndConnect(r);
                    return true;
                }
            }
            catch { return false; }
        }

        public static bool TimestampFresh(byte[] ts, int toleranceSeconds = 10)
        {
            if (ts == null || ts.Length != 7) return false;
            try
            {
                DateTime dt = new DateTime(ts[0] * 100 + ts[1], ts[2], ts[3], ts[4], ts[5], ts[6], DateTimeKind.Utc);
                return Math.Abs((DateTime.UtcNow - dt).TotalSeconds) <= toleranceSeconds;
            }
            catch (ArgumentOutOfRangeException) { return false; }
        }
        
        public static void StartServerCom(bool secure = true)
        {
            Thread thread = new Thread(() =>
            {
                if (checkPortTcp(50355))
                {
                    MessageBox.Show("It appears that another program/launcher is using the port that ReBlox uses, please close the program that uses the port and relaunch the launcher.", "ReBlox", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return;
                }
                else
                {
                    tcpListener = new TcpListener(IPAddress.Loopback, 50355);
                }
                TelemetryHandler.LogText(0, "Starting TCP Server for RobloxAssetFixer integration with port 50355", "ServerUtils");
                serverComOn = true;
                tcpListener.Start();

                while (serverComOn)
                {
                    try
                    {
                        TelemetryHandler.LogText(0, "Waiting for RobloxAssetFixer request...", "ServerUtils");

                        using (TcpClient client = tcpListener.AcceptTcpClient())
                        {
                            TelemetryHandler.LogText(0, "Potential RobloxAssetFixer server detected! Verifying...", "ServerUtils");
                            IPAddress remote = ((IPEndPoint)client.Client.RemoteEndPoint).Address;
                            NetworkStream stream = client.GetStream();
                            if (secure)
                            {
                                client.ReceiveTimeout = 5000;

                                if (!IPAddress.IsLoopback(remote) || IsBanned(remote)) { client.Close(); continue; }

                                
                                bool ok = false;
                                try { ok = Authenticate(stream); } catch { }

                                if (!ok)
                                {
                                    TelemetryHandler.LogText(1, "Rejected an unauthenticated connection to the server.", "ServerUtils");
                                    client.Close();
                                    continue;
                                }
                            }

                            if (IsBanned(remote))
                            {
                                TelemetryHandler.LogText(0, "Rejecting " + (client.Client.RemoteEndPoint as IPEndPoint).Address + " as it's restricted", "ServerUtils");
                                if (client.Connected) client.Close();
                            }
                            else
                            {
                                byte[] buffer = new byte[524288];
                                int bytesRead;

                                while ((bytesRead = stream.Read(buffer, 0, buffer.Length)) != 0)
                                {
                                    if (CallTryParse(buffer[0].ToString("x2") + buffer[1].ToString("x2") + buffer[2].ToString("x2") + buffer[3].ToString("x2"), NumberStyles.HexNumber))
                                    {
                                        if (int.Parse(buffer[0].ToString("x2") + buffer[1].ToString("x2") + buffer[2].ToString("x2") + buffer[3].ToString("x2"), NumberStyles.HexNumber) == 276312498)
                                        {
                                            try
                                            {
                                                if (buffer[4] == 0x55 && buffer[5] == 0x52 && buffer[6] == 0x53)
                                                {
                                                    byte[] newarray = new byte[bytesRead - 7];
                                                    Buffer.BlockCopy(buffer, 7, newarray, 0, newarray.Length);

                                                    byte[] decompressedBuffer = GzipDecompress(newarray);
                                                    string roblosecurity = Encoding.UTF8.GetString(decompressedBuffer);

                                                    if (roblosecurity.StartsWith("_|WARNING:-DO-NOT-SHARE-THIS.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items.|"))
                                                    {
                                                        TelemetryHandler.LogText(0, "Updating .ROBLOSECURITY with the one received from RobloxAssetFixer...", "ServerUtils");
                                                        byte[] securityKey;
                                                        using (MemoryStream stream2 = new MemoryStream())
                                                        {
                                                            byte[] key = Convert.FromBase64String(Properties.Settings.Default.Key);
                                                            byte[] newKey = new byte[16];
                                                            if (key[0] == 0x23 && key[1] == 0xDE)
                                                            {
                                                                Array.Copy(key, 3, newKey, 0, 16);
                                                            }
                                                            else
                                                            {
                                                                Array.Copy(key, 0, newKey, 0, 16);
                                                            }
                                                            byte[] finalKey = newKey.Reverse().ToArray();
                                                            EncryptDataToStream(GzipCompress(Encoding.UTF8.GetBytes(roblosecurity.Trim(new char[] { '\0' }))), finalKey, DataProtectionScope.CurrentUser, stream2);
                                                            securityKey = stream2.ToArray();
                                                        }
                                                        Properties.Settings.Default.ROBLOSECURITY = Convert.ToBase64String(securityKey);
                                                        Properties.Settings.Default.Save();
                                                        TelemetryHandler.LogText(0, ".ROBLOSECURITY has been updated! This should cause less 401 errors.", "ServerUtils");
                                                        stream.Write(Encoding.UTF8.GetBytes("200"), 0, Encoding.UTF8.GetBytes("200").Length);
                                                        client.Close();
                                                    }
                                                    else
                                                    {
                                                        TelemetryHandler.LogText(1, "Invalid .ROBLOSECURITY detected, returning to the server as an error...", "ServerUtils");
                                                        stream.Write(Encoding.UTF8.GetBytes("invalid"), 0, Encoding.UTF8.GetBytes("invalid").Length);
                                                    }
                                                }
                                                else if (buffer[4] == 0x47 && buffer[5] == 0x55 && buffer[6] == 0x53)
                                                {
                                                    TelemetryHandler.LogText(0, "Sending user settings to " + remote, "ServerUtils");
                                                    stream.Write(Encoding.UTF8.GetBytes("{\"username\": \"" + Properties.Settings.Default.username + "\", \"id\": " + Properties.Settings.Default.UserId + ", \"accountOver13\": " + Properties.Settings.Default.AccountOver13.ToString().ToLower() + ", \"membership\": \"" + Properties.Settings.Default.Membership.Replace(" ", "") + "\"}"), 0, Encoding.UTF8.GetBytes("{\"username\": \"" + Properties.Settings.Default.username + "\", \"id\": " + Properties.Settings.Default.UserId + ", \"accountOver13\": " + Properties.Settings.Default.AccountOver13 + ", \"membership\": \"" + Properties.Settings.Default.Membership.Replace(" ", "") + "\"}").Length); ;
                                                    TelemetryHandler.LogText(0, "User settings has been sent to the server!", "ServerUtils");
                                                    client.Close();
                                                }
                                                else if (buffer[4] == 0x47 && buffer[5] == 0x52 && buffer[6] == 0x53)
                                                {
                                                    string timestamp = getTimestamp(DateTime.UtcNow);
                                                    byte[] newarray = new byte[bytesRead - 7];
                                                    Buffer.BlockCopy(buffer, 7, newarray, 0, newarray.Length);
                                                    if (Encoding.UTF8.GetString(newarray).Trim(new char[] { '\0' }) == timestamp)
                                                    {
                                                        byte[] key = Convert.FromBase64String(Properties.Settings.Default.Key);
                                                        byte[] newKey = new byte[16];
                                                        if (key[0] == 0x23 && key[1] == 0xDE)
                                                        {
                                                            Array.Copy(key, 3, newKey, 0, 16);
                                                        }
                                                        else
                                                        {
                                                            Array.Copy(key, 0, newKey, 0, 16);
                                                        }
                                                        byte[] finalKey = newKey.Reverse().ToArray();
                                                        byte[] roblosecurity = DecryptDataFromByteArray(finalKey, DataProtectionScope.CurrentUser, Convert.FromBase64String(Properties.Settings.Default.ROBLOSECURITY));
                                                        TelemetryHandler.LogText(0, "Sending .ROBLOSECURITY to server...", "ServerUtils");
                                                        stream.Write(roblosecurity, 0, roblosecurity.Length);
                                                        TelemetryHandler.LogText(0, ".ROBLOSECURITY sent to the server!", "ServerUtils");
                                                        client.Close();
                                                    }
                                                    else
                                                    {
                                                        stream.Write(Encoding.UTF8.GetBytes("invalid"), 0, Encoding.UTF8.GetBytes("invalid").Length);
                                                        TelemetryHandler.LogText(1, "A server attempted to grab your ROBLOSECURITY! Server IP: " + remote + " Expected time: " + timestamp + " Received time: " + Encoding.UTF8.GetString(newarray).Trim(new char[] { '\0' }), "ServerUtils");
                                                    }
                                                }
                                                else if (buffer[4] == 0x41 && buffer[5] == 0x53 && buffer[6] == 0x4C)
                                                {
                                                    string parsedAssetPacks = Properties.Settings.Default.AssetPackEnabled;
                                                    byte[] result = new byte[] { };
                                                    if (parsedAssetPacks.Length > 0)
                                                    {
                                                        string[] assetPacks = parsedAssetPacks.Split('|');
                                                        for (int i = 0; i < assetPacks.Length; i++)
                                                        {
                                                            if (assetPacks[i].StartsWith(".\\") && datafolder == Path.GetDirectoryName(Application.ExecutablePath) + @"\data")
                                                            {
                                                                assetPacks[i] = datafolder + assetPacks[i].Remove(0, 6);
                                                            }
                                                            else if (assetPacks[i].StartsWith(".\\") == false && datafolder == Path.GetDirectoryName(Application.ExecutablePath) + @"\data")
                                                            {
                                                                assetPacks[i] = null;
                                                            }
                                                            else if (assetPacks[i].StartsWith(".\\") && datafolder != Path.GetDirectoryName(Application.ExecutablePath) + @"\data")
                                                            {
                                                                assetPacks[i] = null;
                                                            }
                                                        }
                                                        parsedAssetPacks = string.Join("|", assetPacks.Where(p => !string.IsNullOrEmpty(p)));
                                                        //The most ridiculous code you'll ever see
                                                        result = GzipCompress(Encoding.UTF8.GetBytes(Convert.ToBase64String(Encoding.UTF8.GetBytes(parsedAssetPacks))));
                                                    }
                                                    TelemetryHandler.LogText(0, "Sending asset pack list to " + remote, "ServerUtils");
                                                    stream.Write(result, 0, result.Length);
                                                    TelemetryHandler.LogText(0, "The asset pack list has been sent to the server!", "ServerUtils");
                                                    client.Close();
                                                }
                                                else if (buffer[4] == 0x4A && buffer[5] == 0x53 && buffer[6] == 0x47)
                                                {
                                                    byte[] newarray = new byte[bytesRead - 8];
                                                    Buffer.BlockCopy(buffer, 8, newarray, 0, newarray.Length);
                                                    string[] data = Encoding.UTF8.GetString(newarray).Trim(new char[] { '\0' }).Split('\n');
                                                    if (data.Length == 9)
                                                    {
                                                        SetupJoinScriptEx(data[0], CallTryParse(data[1], NumberStyles.Integer) ? int.Parse(data[1]) : 53640, CallTryParse(data[2], NumberStyles.Integer) ? long.Parse(data[2]) : (Properties.Settings.Default.LongUserIdExperiment ? Properties.Settings.Default.UserIdLong : Properties.Settings.Default.UserId), data[3], CallTryParse(data[4], NumberStyles.Integer) ? ulong.Parse(data[4]) : 1818, data[5], CallTryParseBool(data[6]) ? bool.Parse(data[6]) : false, CallTryParseBool(data[7]) ? bool.Parse(data[7]) : false, CallTryParse(data[8], NumberStyles.Number) ? (int.Parse(data[8]) > 1 ? true : false) : false);
                                                        stream.Write(Encoding.UTF8.GetBytes("200"), 0, Encoding.UTF8.GetBytes("200").Length);
                                                        client.Close();
                                                    }
                                                    else
                                                    {
                                                        TelemetryHandler.LogText(0, "Invalid length sent from " + remote + " (Expected length of 9, received " + data.Length + ")", "ServerUtils");
                                                        stream.Write(Encoding.UTF8.GetBytes("invalid"), 0, Encoding.UTF8.GetBytes("invalid").Length);
                                                    }
                                                }
                                                else if (buffer[4] == 0x43 && buffer[5] == 0x46 && buffer[6] == 0x42)
                                                {
                                                    byte[] newarray = new byte[bytesRead - 7];
                                                    Buffer.BlockCopy(buffer, 7, newarray, 0, newarray.Length);

                                                    using (MemoryStream stream1 = new MemoryStream(Convert.FromBase64String(Encoding.UTF8.GetString(GzipDecompress(newarray)).Trim(new char[] { '\0' }))))
                                                    {
                                                        if (ImageUtils.isValidImage(stream1))
                                                        {
                                                            Properties.Settings.Default.FullBodyBase64 = Encoding.UTF8.GetString(GzipDecompress(newarray)).Trim(new char[] { '\0' });
                                                            Properties.Settings.Default.Save();
                                                            stream.Write(Encoding.UTF8.GetBytes("200"), 0, Encoding.UTF8.GetBytes("200").Length);
                                                        }
                                                        else
                                                        {
                                                            stream.Write(Encoding.UTF8.GetBytes("invalid"), 0, Encoding.UTF8.GetBytes("invalid").Length);
                                                        }
                                                    }
                                                }
                                                else if (buffer[4] == 0x43 && buffer[5] == 0x48 && buffer[6] == 0x53)
                                                {
                                                    byte[] newarray = new byte[bytesRead - 7];
                                                    Buffer.BlockCopy(buffer, 7, newarray, 0, newarray.Length);

                                                    using (MemoryStream stream1 = new MemoryStream(Convert.FromBase64String(Encoding.UTF8.GetString(GzipDecompress(newarray)).Trim(new char[] { '\0' }))))
                                                    {
                                                        if (ImageUtils.isValidImage(stream1))
                                                        {
                                                            Properties.Settings.Default.HeadshotBase64 = Encoding.UTF8.GetString(GzipDecompress(newarray));
                                                            Properties.Settings.Default.Save();
                                                            stream.Write(Encoding.UTF8.GetBytes("200"), 0, Encoding.UTF8.GetBytes("200").Length);
                                                        }
                                                        else
                                                        {
                                                            stream.Write(Encoding.UTF8.GetBytes("invalid"), 0, Encoding.UTF8.GetBytes("invalid").Length);
                                                        }
                                                    }

                                                }
                                                else if (buffer[4] == 0x46 && buffer[5] == 0x43 && buffer[6] == 0x48 && buffer[7] == 0x53)
                                                {
                                                    byte[] newarray = new byte[bytesRead - 8];
                                                    Buffer.BlockCopy(buffer, 8, newarray, 0, newarray.Length);

                                                    using (MemoryStream stream1 = new MemoryStream(Convert.FromBase64String(Encoding.UTF8.GetString(GzipDecompress(newarray)).Trim(new char[] { '\0' }))))
                                                    {
                                                        if (ImageUtils.isValidImage(stream1))
                                                        {
                                                            Properties.Settings.Default.HeadshotBase64 = Encoding.UTF8.GetString(GzipDecompress(newarray));
                                                            Properties.Settings.Default.Save();
                                                            stream.Write(Encoding.UTF8.GetBytes("200"), 0, Encoding.UTF8.GetBytes("200").Length);
                                                            if (rccrenderer > 0)
                                                            {
                                                                try
                                                                {
                                                                    using (Process rccservice = Process.GetProcessById(rccrenderer))
                                                                        if (rccservice.HasExited == false) rccservice.Kill();
                                                                }
                                                                catch
                                                                {
                                                                    //ignore
                                                                }
                                                            }

                                                        }
                                                        else
                                                        {
                                                            stream.Write(Encoding.UTF8.GetBytes("invalid"), 0, Encoding.UTF8.GetBytes("invalid").Length);
                                                        }
                                                    }

                                                }
                                                else if (buffer[4] == 0x46 && buffer[5] == 0x43 && buffer[6] == 0x46 && buffer[7] == 0x42)
                                                {
                                                    byte[] newarray = new byte[bytesRead - 8];
                                                    Buffer.BlockCopy(buffer, 8, newarray, 0, newarray.Length);

                                                    using (MemoryStream stream1 = new MemoryStream(Convert.FromBase64String(Encoding.UTF8.GetString(GzipDecompress(newarray)).Trim(new char[] { '\0' }))))
                                                    {
                                                        if (ImageUtils.isValidImage(stream1))
                                                        {
                                                            Properties.Settings.Default.FullBodyBase64 = Encoding.UTF8.GetString(GzipDecompress(newarray)).Trim(new char[] { '\0' });
                                                            Properties.Settings.Default.Save();
                                                            stream.Write(Encoding.UTF8.GetBytes("200"), 0, Encoding.UTF8.GetBytes("200").Length);
                                                            if (rccrenderer > 0)
                                                            {
                                                                try
                                                                {
                                                                    using (Process rccservice = Process.GetProcessById(rccrenderer))
                                                                        if (rccservice.HasExited == false) rccservice.Kill();
                                                                }
                                                                catch
                                                                {
                                                                    //ignore
                                                                }
                                                            }
                                                        }
                                                        else
                                                        {
                                                            stream.Write(Encoding.UTF8.GetBytes("invalid"), 0, Encoding.UTF8.GetBytes("invalid").Length);
                                                        }
                                                    }
                                                }
                                                else
                                                {

                                                    if (client.Connected)
                                                    {
                                                        TelemetryHandler.LogText(1, "Invalid/garbage data sent from " + remote + ", banning IP for 10 seconds", "ServerUtils");
                                                        BanIP(remote);
                                                    }
                                                }
                                            }
                                            catch (Exception e)
                                            {
                                                TelemetryHandler.LogText(2, "Something went wrong while processing the request! Disconnecting the client...\r\n\r\nMessage: " + e.Message + "\r\n\r\nStack Trace:\r\n" + e.StackTrace, "ServerUtils");
                                            }
                                        }
                                    }
                                    else
                                    {
                                        TelemetryHandler.LogText(1, "Failed to verify the session of " + remote, "ServerUtils");
                                        stream.Write(Encoding.UTF8.GetBytes("invalid"), 0, Encoding.UTF8.GetBytes("invalid").Length);
                                    }

                                }
                                if (client.Connected) client.Close();
                                TelemetryHandler.LogText(0, "RobloxAssetFixer server disconnected from the launcher.", "ServerUtils");
                            }
                        }
                    }
                    catch (SocketException)
                    {
                        //ignore
                    }
                    catch (ObjectDisposedException)
                    {
                        //the server died, ignore please.
                    }
                    catch (Exception e)
                    {
                        TelemetryHandler.LogText(0, "Something went wrong while running the TCP server! RobloxAssetFixer integration may not be available.\r\n\r\nMessage: " + e.Message + "\r\n\r\nStack Trace:\r\n" + e.StackTrace, "ServerUtils");
                    }
                }


            });
            thread.TrySetApartmentState(ApartmentState.STA);
            thread.IsBackground = true;
            thread.Start();
        }

        public static void stopServerCom()
        {
            if (serverComOn)
            {
                serverComOn = false;
                tcpListener.Stop();
            }
        }

        static private IEnumerable<string> Split(string str, int chunkSize)
        {
            return Enumerable.Range(0, str.Length / chunkSize).Select(i => str.Substring(i * chunkSize, chunkSize));
        }

        public static void StartListServer(string version, string mapName, string serverName, int port = 53640)
        {
            try
            {

                if (serverOn == false)
                {
                    if (port < 65535 && port > 0)
                    {
                        if (File.Exists(datafolder + @"\keys\public.txt") && File.Exists(datafolder + @"\keys\private.txt"))
                        {
                            if (Properties.Settings.Default.PrivateServer) return;
                            if (checkPortUdp(50358) && serverUdpClient == null)
                            {
                                return;
                            }
                            else
                            {
                                if (serverUdpClient == null)
                                {
                                    serverUdpClient = new UdpClient(50358);
                                }
                            }
                            serverOn = true;
                            byte[] publicKeyfromServer = Convert.FromBase64String(File.ReadAllText(datafolder + @"\keys\public.txt"));
                            byte[] privateKeyfromServer = Convert.FromBase64String(File.ReadAllText(datafolder + @"\keys\private.txt"));
                            NetworkInterface[] nics = NetworkInterface.GetAllNetworkInterfaces();
                            foreach (NetworkInterface n in nics)
                            {
                                if (n.OperationalStatus != OperationalStatus.Up || !n.SupportsMulticast) continue;
                                foreach (UnicastIPAddressInformation ua in n.GetIPProperties().UnicastAddresses)
                                    if (ua.Address.AddressFamily == AddressFamily.InterNetwork)
                                        try { serverUdpClient.JoinMulticastGroup(IPAddress.Parse("231.100.2.3"), ua.Address); } catch { }
                            }
                            serverUdpClient.Client.ReceiveTimeout = 5500;
                            serverUdpClient.Client.SendTimeout = 5500;
                            int myGeneration = Interlocked.Increment(ref listGeneration);
                            Thread thread = new Thread(() =>
                            {
                                IPEndPoint ipEndPoint = new IPEndPoint(IPAddress.Any, 0);
                                while (serverOn == true && myGeneration == Volatile.Read(ref listGeneration))
                                {
                                    try
                                    {
                                        byte[] data = serverUdpClient.Receive(ref ipEndPoint);

                                        using (MemoryStream stream = new MemoryStream(data))
                                        {
                                            using (BinaryReader reader = new BinaryReader(stream))
                                            {
                                                int publicKeyLength = reader.ReadInt32();
                                                if (publicKeyLength <= 0 || publicKeyLength > data.Length - 4) continue;
                                                if (publicKeyLength > 0)
                                                {
                                                    byte[] publicKeyfromClient = reader.ReadBytes(publicKeyLength);
                                                    //time to compare!
                                                    if (publicKeyfromClient.SequenceEqual(publicKeyfromServer))
                                                    {
                                                        //has the same exact public key, so should be easy to write a response to make them verify on their side
                                                        int timestampLength = reader.ReadInt32();
                                                        if (timestampLength <= 0 || timestampLength > 14) continue;
                                                        if (timestampLength > 0)
                                                        {
                                                            List<byte> timestampList = new List<byte>(); //needed for size check
                                                            string timestampGenerated = getTimestamp(DateTime.UtcNow);
                                                            string[] timestampSplitted = Split(timestampGenerated, 2).ToArray();

                                                            for (int i = 0; i < timestampSplitted.Length; i++)
                                                            {
                                                                timestampList.Add(byte.Parse(timestampSplitted[i]));
                                                            }

                                                            byte[] timestampConverted = timestampList.ToArray();
                                                            if (timestampLength == timestampConverted.Length)
                                                            {
                                                                byte[] timestamp = reader.ReadBytes(timestampLength);

                                                                if (TimestampFresh(timestamp)) //consider the drift as well
                                                                {
                                                                    byte action = reader.ReadByte();
                                                                    if (action == 0x01)
                                                                    {
                                                                        //ping this guy
                                                                        byte[] container = new byte[] { 0x52, 0x53, 0x4C, 0x31 };

                                                                        timestampList.Clear();

                                                                        timestampGenerated = getTimestamp(DateTime.UtcNow);
                                                                        timestampSplitted = Split(timestampGenerated, 2).ToArray();

                                                                        for (int i = 0; i < timestampSplitted.Length; i++)
                                                                        {
                                                                            timestampList.Add(byte.Parse(timestampSplitted[i]));
                                                                        }

                                                                        timestampConverted = timestampList.ToArray();

                                                                        //content now


                                                                        using (RSACryptoServiceProvider provider = new RSACryptoServiceProvider())
                                                                        {
                                                                            provider.ImportCspBlob(privateKeyfromServer);
                                                                            string content = "pong|-|" + Properties.Settings.Default.ServerId + "|-|";

                                                                            byte[] contentbytes = Encoding.UTF8.GetBytes(content);
                                                                            byte[] encryptedValue = provider.Encrypt(Encoding.UTF8.GetBytes(port.ToString()), false);
                                                                            byte[] encryptedValue2 = provider.Encrypt(Encoding.UTF8.GetBytes(version), false);
                                                                            byte[] beforethecherry = Encoding.UTF8.GetBytes("|-|" + Uri.EscapeDataString(mapName) + "|-|" + Uri.EscapeDataString(Properties.Settings.Default.version) + "|-|");
                                                                            byte[] cherriesontop = Encoding.UTF8.GetBytes("|-|" + Uri.EscapeDataString(serverName));
                                                                            byte[] combined = new byte[contentbytes.Length + encryptedValue2.Length + beforethecherry.Length + encryptedValue.Length + cherriesontop.Length];

                                                                            Buffer.BlockCopy(contentbytes, 0, combined, 0, contentbytes.Length);
                                                                            Buffer.BlockCopy(encryptedValue2, 0, combined, contentbytes.Length, encryptedValue2.Length);
                                                                            Buffer.BlockCopy(beforethecherry, 0, combined, contentbytes.Length + encryptedValue2.Length, beforethecherry.Length);
                                                                            Buffer.BlockCopy(encryptedValue, 0, combined, contentbytes.Length + encryptedValue2.Length + beforethecherry.Length, encryptedValue.Length);
                                                                            Buffer.BlockCopy(cherriesontop, 0, combined, contentbytes.Length + encryptedValue2.Length + beforethecherry.Length + encryptedValue.Length, cherriesontop.Length);

                                                                            byte[] contentCompressed = GzipCompress(combined);

                                                                            byte[] signature = HashAndSignBytes(contentCompressed, provider.ExportParameters(true));

                                                                            byte[] resultResponse = new byte[container.Length + 4 + publicKeyfromServer.Length + 4 + timestampConverted.Length + 4 + signature.Length + 4 + contentCompressed.Length];

                                                                            Buffer.BlockCopy(container, 0, resultResponse, 0, container.Length);
                                                                            byte[] publicKeyLengthServer = BitConverter.GetBytes(publicKeyfromServer.Length);
                                                                            if (BitConverter.IsLittleEndian == false)
                                                                                Array.Reverse(publicKeyLengthServer);

                                                                            Buffer.BlockCopy(publicKeyLengthServer, 0, resultResponse, container.Length, 4);
                                                                            Buffer.BlockCopy(publicKeyfromServer, 0, resultResponse, container.Length + 4, publicKeyfromServer.Length);
                                                                            byte[] timestampLengthServer = BitConverter.GetBytes(timestampConverted.Length);
                                                                            if (BitConverter.IsLittleEndian == false)
                                                                                Array.Reverse(timestampLengthServer);

                                                                            Buffer.BlockCopy(timestampLengthServer, 0, resultResponse, container.Length + 4 + publicKeyfromServer.Length, 4);
                                                                            Buffer.BlockCopy(timestampConverted, 0, resultResponse, container.Length + 4 + publicKeyfromServer.Length + 4, timestampConverted.Length);

                                                                            byte[] signatureLength = BitConverter.GetBytes(signature.Length);
                                                                            if (BitConverter.IsLittleEndian == false)
                                                                                Array.Reverse(signatureLength);

                                                                            Buffer.BlockCopy(signatureLength, 0, resultResponse, container.Length + 4 + publicKeyfromServer.Length + 4 + timestampConverted.Length, 4);
                                                                            Buffer.BlockCopy(signature, 0, resultResponse, container.Length + 4 + publicKeyfromServer.Length + 4 + timestampConverted.Length + 4, signature.Length);

                                                                            byte[] contentLength = BitConverter.GetBytes(contentCompressed.Length);
                                                                            if (BitConverter.IsLittleEndian == false)
                                                                                Array.Reverse(contentLength);

                                                                            Buffer.BlockCopy(contentLength, 0, resultResponse, container.Length + 4 + publicKeyfromServer.Length + 4 + timestampConverted.Length + 4 + signature.Length, 4);
                                                                            Buffer.BlockCopy(contentCompressed, 0, resultResponse, container.Length + 4 + publicKeyfromServer.Length + 4 + timestampConverted.Length + 4 + signature.Length + 4, contentCompressed.Length);

                                                                            serverUdpClient.Send(resultResponse, resultResponse.Length, ipEndPoint);
                                                                        }
                                                                    }
                                                                    else
                                                                    {
                                                                        TelemetryHandler.LogText(0, "Ignoring " + ipEndPoint.Address.ToString() + " due to an invalid request.", "ServerList");
                                                                    }
                                                                }
                                                                else
                                                                {
                                                                    TelemetryHandler.LogText(0, "Ignoring " + ipEndPoint.Address.ToString() + " due to an invalid timestamp received. (expected " + timestampGenerated + ", got " + BitConverter.ToString(timestamp).Replace("-", "") + ")", "ServerList");
                                                                }
                                                            }
                                                            else
                                                            {
                                                                TelemetryHandler.LogText(0, "Ignoring " + ipEndPoint.Address.ToString() + " due to an invalid timestamp length received.", "ServerList");
                                                            }
                                                        }
                                                        else
                                                        {
                                                            TelemetryHandler.LogText(0, "Ignoring " + ipEndPoint.Address.ToString() + " due to missing timestamp.", "ServerList");
                                                        }
                                                    }
                                                    else
                                                    {
                                                        TelemetryHandler.LogText(0, "Ignoring " + ipEndPoint.Address.ToString() + " due to an invalid public key.", "ServerList");
                                                    }
                                                }
                                                else
                                                {
                                                    TelemetryHandler.LogText(0, "Ignoring " + ipEndPoint.Address.ToString() + " due to an invalid public key.", "ServerList");
                                                }
                                            }
                                        }
                                    }
                                    catch (SocketException)
                                    {
                                        //don't fill my logs please
                                    }
                                    catch (ObjectDisposedException)
                                    {
                                        //same with you   
                                    }
                                    catch (Exception ex)
                                    {
                                        TelemetryHandler.LogText(1, "Something went wrong while running the UDP Server! Server listing may not be available! " + ex, "ServerList");
                                    }
                                }
                            });
                            thread.IsBackground = true;
                            thread.TrySetApartmentState(ApartmentState.STA);
                            thread.Start();
                        }
                        else
                        {
                            TelemetryHandler.LogText(2, "Can't start the server list without the proper private and public key!", "ServerList");
                        }
                    }
                    else
                    {
                        TelemetryHandler.LogText(2, "Can't start the server list due to invalid port.", "ServerList");
                    }
                }
            }
            catch (Exception ex)
            {
                TelemetryHandler.LogText(1, "Something went wrong while running the UDP Server! Server listing may not be available! " + ex.Message + "\r\n\r\nStack Trace:\r\n" + ex.StackTrace, "ServerList");
            }
        }

        public static void StopListServer()
        {
            if (serverOn == true)
            {
                serverOn = false;
                serverUdpClient.Close();
                serverUdpClient = null;
            }
            
        }

        //SOAP server

        public static async Task<bool> WaitForSOAPAsync(Process rcc, int timeoutMs = 30000)
        {
            Stopwatch sw = Stopwatch.StartNew();
            Exception lastError = null;

            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                if (rcc != null && rcc.HasExited)
                {
                    TelemetryHandler.LogText(2, "RCCService exited before SOAP was ready.", "ServerUtils");
                    return false;
                }

                try
                {
                    string reply = await Task.Run(() => SOAP.HelloWorld(64989, "reblox.zip", "127.0.0.1", false));
                    if (reply != null && reply.Contains("Hello World")) return true;
                }
                catch (Exception ex)
                {
                    lastError = ex;
                }

                await Task.Delay(250);
            }

            return false;
        }
    }
}