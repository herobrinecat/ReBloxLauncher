using Microsoft.CSharp.RuntimeBinder;
using ReBloxLauncher.Classes;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq.Expressions;
using System.Net;
using System.Runtime.CompilerServices;
using System.Text;
using System.Windows.Forms;
namespace ReBloxLauncher
{
    public class SOAP
    {
        private class MyWebClient : WebClient
        {
            protected override WebRequest GetWebRequest(Uri address)
            {
                WebRequest w = base.GetWebRequest(address);
                w.Timeout = (int)Math.Floor(TimeSpan.FromSeconds(3).TotalMilliseconds);
                w.Proxy = null;
                return w;
            }
        }

        private static string GenerateContentXML(string baseUrl, string baseContent)
        {
            return $"<?xml version=\"1.0\" encoding=\"UTF-8\"?>\r\n<SOAP-ENV:Envelope xmlns:SOAP-ENV=\"http://schemas.xmlsoap.org/soap/envelope/\" xmlns:SOAP-ENC=\"http://schemas.xmlsoap.org/soap/encoding/\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\" xmlns:ns2=\"http://{baseUrl}/RCCServiceSoap\" xmlns:ns1=\"http://{baseUrl}/\" xmlns:ns3=\"http://{baseUrl}/RCCServiceSoap12\">\r\n\t<SOAP-ENV:Body>{baseContent}\t</SOAP-ENV:Body>\r\n</SOAP-ENV:Envelope>";
        }

        private static string GenerateRBXGSContentXML(string baseContent)
        {
            return $"<soap:Envelope xmlns:soap=\"http://schemas.xmlsoap.org/soap/envelope/\" xmlns:soapenc=\"http://schemas.xmlsoap.org/soap/encoding/\" xmlns:roblox=\"urn:Roblox\">\r\n\t<soap:Body>\r\n\t\t{baseContent}\r\n\t</soap:Body>\r\n</soap:Envelope>";
        }

        private static string SendRequestToGameServer(
       int servicePort = 64989,
       string action = "HelloWorld",
       string content = "\t\t<ns1:HelloWorld>\r\n\t\t</ns1:HelloWorld>",
       string url = "roblox.com",
       string ip = "127.0.0.1",
       bool isRBXGS = false)
        {
            using (MyWebClient webClient = new MyWebClient())
            {
                try
                {
                    string data = isRBXGS ? GenerateRBXGSContentXML(content) : GenerateContentXML(url, content);
                    webClient.Encoding = Encoding.UTF8;
                    webClient.Headers.Add("Accept", "text/xml");
                    webClient.Headers.Add("Expect", "text/xml");
                    webClient.Headers.Add("Cache-Control", "no-cache");
                    webClient.Headers.Add("Pragma", "no-cache");
                    webClient.Headers.Add("SOAPAction", action);
                    return isRBXGS ? webClient.UploadString($"http://{ip}/RBXGS/WebService.dll", data) : webClient.UploadString($"http://{ip}:{servicePort}", data);
                }
                catch (WebException ex)
                {
                    string body = "";
                    try
                    {
                        if (ex.Response != null)
                            using (StreamReader reader = new StreamReader(ex.Response.GetResponseStream()))
                                body = reader.ReadToEnd();
                    }
                    catch (Exception) { }
                    
                    if (action != "HelloWorld")
                        TelemetryHandler.LogText(2, $"<ERROR> Error whilst sending {action} request to service port {servicePort}: {ex.Message}", "SOAP");
                    return "Error";
                }
            }
        }

        private static string ParseArguments(List<LuaValueNew> args = null, bool rbxgsMode = false)
        {
            if (args == null || !rbxgsMode) return "";

            StringBuilder sb = new StringBuilder();
            foreach (LuaValueNew a in args)
            {
                string value = Convert.ToString((object)a.value, System.Globalization.CultureInfo.InvariantCulture);
                sb.Append($"<ns1:LuaValue><ns1:type>{a.type}</ns1:type><ns1:value>{Esc(value)}</ns1:value></ns1:LuaValue>");
            }
            return sb.ToString();
        }

        private static string Esc(string s) => System.Security.SecurityElement.Escape(s ?? "");
        private static string CreateScriptExecutionModel(Script script = null, bool rbxgsMode = false)
        {
            return rbxgsMode ? $"<environmentID>{script.environmentID}</environmentID><script>{Esc(script.script)}</script><arguments><count>{script.arguments?.Count ?? 0}</count><items soapenc:arrayType=\"roblox:LuaValue1[0]\">{SOAP.ParseArguments(script.arguments, true)}</items></arguments><name>{Esc(script.name)}</name>" : $"<ns1:script>\r\n\t\t\t<ns1:name>{Esc(script.name)}</ns1:name>\r\n\t\t\t<ns1:script>{Esc(script.script)}</ns1:script>\r\n\t\t\t<ns1:arguments>{SOAP.ParseArguments(script.arguments)}</ns1:arguments></ns1:script>";
        }

        public static string Execute(int servicePort = 64989, string jobID = "Test", Script script = null, string url = "roblox.com", string ip = "127.0.0.1", bool rbxgsMode = false)
        {
            if (rbxgsMode)
            {
                return SOAP.SendRequestToGameServer(0, "Execute", "<roblox:Execute>" + SOAP.CreateScriptExecutionModel(script, true) + "</roblox:Execute>", "", ip, true);
            }
            return SOAP.SendRequestToGameServer(servicePort, "Execute", string.Concat(new string[]
            {
                "\t\t<ns1:Execute>\r\n\t\t\t<ns1:jobID>",
                jobID,
                "</ns1:jobID>\r\n\t\t\t",
                SOAP.CreateScriptExecutionModel(script, false),
                "\r\n\t\t</ns1:Execute>"
            }), url, ip, false);
        }

        public static string HelloWorld(int servicePort = 64989, string url = "roblox.com", string ip = "127.0.0.1", bool rbxgsMode = false)
        {
            return SOAP.SendRequestToGameServer(servicePort, content: rbxgsMode ? "<roblox:HelloWorld/>" : "\t\t<ns1:HelloWorld>\r\n\t\t</ns1:HelloWorld>", url: url, ip: ip, isRBXGS: rbxgsMode);
        }


    }

}
