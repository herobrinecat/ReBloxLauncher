process.stdout.write(
    String.fromCharCode(27) + "]0;RobloxAssetFixer Server" + String.fromCharCode(7)
)
process.stdout.write("\x1Bc")
console.log("\x1b[32m%s\x1b[0m", "<INFO> Starting server...")

const express = require("express");
const https = require("https");
const http = require("http")
const filesystem = require("fs");
const zlib = require("zlib")
const crypto = require("crypto")
const readline = require("readline")
const path = require("path")
const jwt = require("jsonwebtoken");
const os = require("os")
const { Socket } = require("net")

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

const launcherSecret = Buffer.from(process.env.REBLOX_COM_SECRET || "", "base64")

class LauncherSocket extends Socket {
    constructor() {
        super()
        this._authed = false
        this._failed = false
        this._queue = []
        this.on("error", (err) => {
            if (verbose == true)
                console.log("\x1b[33m%s\x1b[0m", "<WARN> There's an isuse while trying to contact the launcher: " + err.message)
        })
    }

    connect(options, cb) {
        super.connect(options, () => this._handshake(cb))
        this.write = LauncherSocket.prototype.write
        return this
    }

    _handshake(cb) {
        if (launcherSecret.length == 0) {
            console.log("\x1b[33m%s\x1b[0m", "<WARN> REBLOX_COM_SECRET is not set, the launcher will refuse this connection. Start the server from the launcher to ensure that your requests are successful!")
        }
        let timer = null

        const fail = (why) => {
            if (this._authed || this._failed) return
            this._failed = true
            clearTimeout(timer)
            this.removeListener("readable", onReadable)
            this._queue = []
            console.log("\x1b[31m%s\x1b[0m", "<ERROR> Launcher authentication failed: " + why)
            if (cb) cb()
            this.destroy()
            process.nextTick(() => this.emit("end"))
        }

        const onReadable = () => {
            const nonce = this.read(32)
            if (nonce === null) return
            this.removeListener("readable", onReadable)
            clearTimeout(timer)
            if (nonce.length < 32) return fail("The launcher closed the connection during the handshake")

            Socket.prototype.write.call(this, crypto.createHmac("sha256", launcherSecret).update(nonce).digest())
            this._authed = true
            if (cb) cb()
            const queue = this._queue
            this._queue = []
            for (const [method, args] of queue)
                Socket.prototype[method].apply(this, args)
        }

        timer = setTimeout(() => fail("no challenge received (is the launcher up to date?)"), 5000)
        this.on("readable", onReadable)
    }

    write(...args) {
        if (this._failed) return false
        if (!this._authed) { this._queue.push(["write", args]); return true }
        return super.write(...args)
    }

    end(...args) {
        if (this._failed) return this
        if (!this._authed) { this._queue.push(["end", args]); return this }
        return super.end(...args)
    }
}
//Create express server
const app = express();

app.use((req, _, next) => {
    if (req.path.startsWith("//")) {
        req.url = req.url.slice(1)
    }
    next()
})

app.use("/Data/Upload.ashx", express.raw({ limit: "500mb", type: "*/*" }))
app.use("/v1/games/:id/icon", express.raw({ limit: "20mb", type: "*/*" }))
app.use("/avatar/setImage", express.json({ limit: "10mb" }))

app.use(express.json({ limit: "2mb" }))
app.use(express.urlencoded({ extended: true, limit: "2mb" }))
app.use(express.raw({ limit: "2mb", type: '*/*' }))

//User variables
var username = "Player" // can be set with -username
var userId = 1 // can be set with -userid
var accountOver13 = true // can be set with -accountUnder13
var avatarR15 = false // can be set with -r15
var joining = false //Use to make several function contact the host's server instead of simulating it...
var ip = "" // required for joining variable
var enableDataStore = true //Enable DataStore support in RBDF
var enableBadges = true //Enable Badges support in RBDF
var enableFollow = true //Enable Following support in RBDF
var enableFriendships = true //Enable Friendships (Friends) support in RBDF (2016L and below)
var enableOwnedAssets = true //Enable owned assets support in RBDF
var enableDataPersistence = true //Enable Data Persistence support in RBDF (Separate from DataStore)
var AllowGetCurrentUser = false //Sends the GetCurrentUser with the User ID instead of null
var RBDFpath = "./default.rbdf" //A path to the ReLive Datastore File
var robux = 5000 //Total amount of ROBUX

//Server variables
var assetfolder = "./assets" //A directory path where the server will look if there's any assets to use locally
var verbose = false //Gives out more info like what the server is doing
var debuglevel = 2 // 1: Normal Verbose, 2: Extra Verbose
var useAuth = false //ROBLOSECURITY is needed to be filled out to use this, can get other assets apart from Decals (can be set with -useAuth)
var ROBLOSECURITY = "" //This is required to tell the difference between Decal and Image due to assetdelivery update (if useAuth is enabled) (can be set with -ROBLOSECURITY [please put this before -useAuth])
var saveFile = false //Saves the file that's not part of the file assets to the saved folder
var assetsFromServer = false //Makes the asset load from the server instead of emulating if joining (Asset packs for the server you're joining is no longer required!)
var useNewSignatureFormat = true //Uses the rbxsig format when signing scripts
var privateKey = "./../../keys/private.pem" //A path to the private key for signing joinscripts/gameserver/etc.
var private256Key = "./../../keys/privateRBXSIG2.pem" //A path to the private key for signing joinscripts/gameserver/etc in rbxsig2+.
var publicKeyObj = null
var useNewSignatureAssetFormat = true //replaces %ID% with --rbxassetid%ID%
var cloth2021finished = false //A little hacky way to fix an issue in node.js
var notWorkingAssetIds = [] //A list for the asset fetcher to not attempt fetching if they don't work.
var duplicateAssetIds = [] //A list for multiple files with the same id (for optimization reason)
var memoryUserBadge = [] // A list of users that got the badge id (to prevent spam!)
var memoryUsers = [] // A list of users that has connected (estimated)
var duplicateBool = undefined // A check if the assets are duplicated
var lastProductId = 0 //A number for /marketplace/validatepurchase
var isInternetAvailable = false //A check variable for internet
var isRobloxAvailable = false //In case Roblox is banned by your country/ISP!
var RBDFTextFormat = false //Use an older format for RBDF (Not secured for sensitive information, the magic number determines the format...)
var allowTCPLauncher = true //Allows communication between the server and the launcher via TCP, if you're not using the launcher or don't have the launcher, use --disableTCP
var allowUploadFiles = false //Allows uploading of files to your computer (This could pose security risks to your computer, so it's disabled by default)
var forceCanManageTrue = false //Forces the canmanage value to be true (Pre-0.0.1320 behavior)
var enableTextFilter = true //Experimental text filter
var checkROBLOSECURITY = false //A mark for checking ROBLOSECURITY from launcher
var enableHTTPS = true //Enable support for HTTPS (Recommended!)
var proxyUrl = "" //Url to replace roblox.com
var getAssetViaTCP = false //experimental new asset system to replace the old asset system
var assetPackList = []
var secretKey = "thisisarebloxprivatekeyforjwtchange" //A signature for .ROBLOSECURITY
var renderAvatar = false //Allows a endpoint meant for setting headshot and full-body images
var clientVersion = "2021E"
const nodePatched = zlib.constants.BROTLI_DECODER_ERROR_FORMAT_BLOCK_SWITCH !== undefined;
var useOldToolbox = false //Switch between the old version of the toolbox and the new version (2014L<=)
var rbxSigVersion = 1 //Change versions of rbxsig (2 and above uses 2048-bit version of the keys)
var disableTCPAuth = false //Disables the new authentication system for the TCP server, reverting to the one used in 0.0.1330 and below.
var launcher = false //Mark the server as launched from launcher

if (filesystem.existsSync(privateKey)) {
    publicKeyObj = crypto.createPublicKey({
        key: filesystem.readFileSync(privateKey),
        format: "pem"
    })
}

function getUserIdfromROBLOSECURITY(extracttext) {
    if (typeof (extracttext) != "string" || extracttext == "") return
    extracttext = extracttext.replace("_|WARNING:-DO-NOT-SHARE-THIS.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items.|_", "")

    if (jwt.verify(extracttext, secretKey)) {
        var decoded = jwt.decode(extracttext)
        return decoded["userid"]
    }
}

function getByteFromDataType(datatype) {
    switch (datatype) {
        case "DataStore": return 0x00;
        case "Badge": return 0x01;
        case "Following": return 0x02;
        case "Friendship": return 0x03;
        case "OwnedAsset": return 0x04;
        case "DataPersistence": return 0x05;
        default: return 0x06;
    }
}

async function readBinaryRBDF(path, index) {
    if (typeof (path) == "string" && typeof (index) == "number") {
        if (path.endsWith(".rbdf")) {
            if (filesystem.existsSync(path)) {
                if (index > -1) {

                }
            }
        }
    }
}

function removeBinaryRBDF(path, index) {
    if (typeof (path) == "string" && typeof (index) == "number") {
        if (path.endsWith(".rbdf")) {
            if (filesystem.existsSync(path)) {
                if (index > -1) {
                    var data = filesystem.readFileSync(path)
                    var headerverified = false
                    if (Buffer.from([data[0], data[1], data[2], data[3]]).toString("utf8") == "RBDF") {
                        if (Buffer.from([data[4], data[5], data[6], data[7]]).readInt32BE() == 293712399) {
                            headerverified = true
                            if (Buffer.from([data[8], data[9], data[10], data[11], data[12]])) {

                            }
                        }
                    }
                }
            }
        }
    }
}
async function writeBinaryRBDF(path, content, index) {
    if (path.endsWith(".rbdf")) {
        if (filesystem.existsSync(path)) {
            checkRBDFFormat(path).then((result) => {
                if (result == "binary") {
                    if (content != undefined && typeof (content) == "string") {
                        if (index != undefined && index > -1) {
                            //Any index that's above the length will be added as a next item
                            var filebuffer = filesystem.readFileSync(path)


                        }
                    }
                    else {
                        //why no content
                        return
                    }
                }
                else if (result == "text") {
                    //RBDF text-format to binary is not supported as of right now...
                    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<DEBUG> Text-format RBDF detected, ignoring...")
                }
                else {
                    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<DEBUG> Unknown RBDF file, ignoring...")
                }
            })
        }
        else {
            var contentType = Buffer.alloc(1)
            contentType.writeInt8(getByteFromDataType(content.slice(1).split(' ')[0]))
            var signatureText = Buffer.from("RBDF", "utf8")
            var magicNumber = Buffer.alloc(4)
            magicNumber.writeInt32BE(293712399)
            var totalNumData = Buffer.alloc(4)
            totalNumData.writeInt32LE(1)
            var hash = crypto.createHash("md5").update(content).digest()
            var compressedContent = zlib.gzipSync(Buffer.from(content, "utf8"))
            var dataLength = Buffer.alloc(5)
            dataLength.writeUInt32BE(compressedContent.length + hash.length)
            var contentLength = Buffer.alloc(4)
            contentLength.writeUint32BE(compressedContent.length)

            //This is seperated to two buffers to make it be easier to read.
            var headerBuffer = Buffer.concat([signatureText, magicNumber, dataLength, totalNumData])
            var finalBuffer = Buffer.concat([headerBuffer, hash, contentType, contentLength, compressedContent])

            filesystem.writeFileSync(path, finalBuffer)
        }
    }
}

/*writeBinaryRBDF("C:\\Users\\NOAA\\Documents\\binarytest.rbdf", '<DataStore Key="datatest" Scope=global Type=standard DataStoreName="datastore" Value=""true"">').then(() => {
    readBinaryRBDF("C:\\Users\\NOAA\\Documents\\binarytest.rbdf", 1).then((data) => {
        console.log(data.toString("utf8"))
    })
})*/

const MB = 1024 * 1024
function trueRaw(limit) {
    return (req, res, next) => {
        if (req.headers["content-type"] != "*/*") return next()

        const chunks = []
        let size = 0, rejected = false
        req.on("data", chunk => {
            if (rejected) return
            size += chunk.length
            if (size > limit) {
                rejected = true
                chunks.length = 0
                return res.status(413).end()
            }
            chunks.push(chunk)
        })
        req.on("end", () => {
            if (rejected) return
            req.body = Buffer.concat(chunks)
            next()
        })
    }
}
function isNumeric(str) {
    if (typeof str != "string") return false // we only process strings!  
    return !isNaN(str) && // use type coercion to parse the _entirety_ of the string (`parseFloat` alone does not do this)...
        !isNaN(parseFloat(str)) // ...and ensure strings of whitespace fail
}

function parseISOString(s) {
    var b = s.split(/\D+/);
    return new Date(Date.UTC(b[0], --b[1], b[2], b[3], b[4], b[5], b[6]))
}

function checkIp(ip) {
    const ipv4 =
        /^(\d{1,3}\.){3}\d{1,3}$/;
    return ipv4.test(ip)
}

process.on('uncaughtException', (err) => {
    console.log("\x1b[31m%s\x1b[0m", "<ERROR> Something went wrong while trying to process a request, this is usually due to the malformed request that the server can't handle or a bug, please check the error stack below!\n", err)
})

process.on('exit', (code) => {
    console.log("\x1b[0m", "")
})

process.argv.forEach((val) => {
    if (val == "-useAuth") {
        if (useAuth == false) {
            if (ROBLOSECURITY.startsWith("_|WARNING:-DO-NOT-SHARE-THIS.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items.|")) {
                //wow, roblox still uses the old way of saying Robux.
                useAuth = true
            }
            else {
                console.log("\x1b[33m%s\x1b[0m", "<WARN> A valid ROBLOSECURITY is required, disabling useAuth...")
                useAuth = false
            }
        }
    }
    else if (val.startsWith("-ROBLOSECURITY=")) {
        console.log("\x1b[33m%s\x1b[0m", "<WARN> Setting your ROBLOSECURITY via command line is generally insecure! We strongly recommend using --syncROBLOSECURITYfromLauncher (ReBlox 0.0.1320+)")
        ROBLOSECURITY = val.slice(15)
    }
    else if (val.startsWith("-username=")) {
        if (val.slice(10).length >= 3 && val.slice(10).length <= 20) {
            username = val.slice(10).includes('%') ? decodeURI(val.slice(10)) : val.slice(10)
        }
        else {
            console.log("\x1b[33m%s\x1b[0m", "<WARN> A valid username is required if you're using -username, using \"Player\" instead...")
        }
    }
    else if (val.startsWith("-userid=")) {
        if (isNumeric(val.slice(8))) {
            userId = parseInt(val.slice(8))
        }
        else {
            console.log("\x1b[33m%s\x1b[0m", "<WARN> A valid UserId is required if you're using -userid, using 1 instead");
        }
    }
    else if (val == "-accountUnder13") {
        accountOver13 = false
    }
    else if (val == "-r15") {
        avatarR15 = true
    }
    else if (val.startsWith("-ip=")) {
        if (checkIp(val.slice(4))) {
            var interfaces = os.networkInterfaces()
            if (val.slice(4) == "127.0.0.1") {
                console.log("\x1b[31m%s\x1b[0m", "<ERROR> You can't set the IP to yourself! If you're joining, then type the IP address that is not your own.")
                return
            }
            for (var k in interfaces) {
                for (var k2 in interfaces[k]) {
                    var address = interfaces[k][k2]
                    if (address.family === 'IPv4' && !address.internal) {
                        if (address.address == val.slice(4)) {
                            console.log("\x1b[31m%s\x1b[0m", "<ERROR> You can't set the IP to yourself! If you're joining, then type the IP address that is not your own.")
                            return
                        }
                    }
                }
            }
            ip = val.slice(4)
        }
        else {
            console.log("\x1b[31m%s\x1b[0m", "<ERROR> You can't set an invalid IP address, please type a valid IP address and try again.")
        }
    }
    else if (val == "-joining") {
        if (ip != "") {
            joining = true
        }
    }
    else if (val == "-disableDataStore") {
        enableDataStore = false
    }
    else if (val == "-disableBadges") {
        enableBadges = false
    }
    else if (val == "-disableFollowing") {
        enableFollow = false
    }
    else if (val == "-disableOwnedAssets") {
        enableOwnedAssets = false
    }
    else if (val == "-disableFriendships") {
        enableFriendships = false
    }
    else if (val.startsWith("-rbdf=")) {
        if (RBDFpath.endsWith(".rbdf") && filesystem.existsSync(path.dirname(decodeURIComponent(val.slice(6))))) {
            RBDFpath = decodeURIComponent(val.slice(6))
        }
        else {
            console.log("\x1b[31m%s\x1b[0m", "<ERROR> The path you're trying to set is invalid.")
        }
    }
    else if (val == "-assetFromServer") {
        assetsFromServer = true
    }
    else if (val == "-disableNewSignature") {
        useNewSignatureFormat = false
    }
    else if (val == "-disableNewSignatureAsset") {
        useNewSignatureAssetFormat = false
    }
    else if (val.trim().startsWith("-robux=")) {
        if (isNumeric(val.trim().slice(7))) {
            robux = parseInt(val.trim().slice(7))
        }
    }
    else if (val == "--allowGetCurrentUser") {
        AllowGetCurrentUser = true
    }
    else if (val == "--useRBDFTextFormat") {
        RBDFTextFormat = true
        console.log("\x1b[33m%s\x1b[0m", "<WARN> Even though the text format will remain and continue to be supported in the server for compatibility reason, it is generally unsecure for sensitive information. (However, the text format will still be updated along with the binary file format, but if you're looking at the old RBDF files, it will be auto-detected as a text format, so most of the time you won't need --useRBDFTextFormat. This will also mark the binary format as invalid.)")
    }
    else if (val == "--disableTCP") {
        console.log("\x1b[33m%s\x1b[0m", "<WARN> Any changes that occurs that requires a change to the launcher will not be saved. Due to this, it will only be saved in this session only.")
        allowTCPLauncher = false
    }
    else if (val == "--allowUploadingFiles") {
        console.log("\x1b[33m%s\x1b[0m", "<WARN> Allowing clients to upload files to your computer can contains security risks (viruses, inappropriate files, etc). It is recommended that you turn this off if you're running a public server.")
        allowUploadFiles = true
    }
    else if (val == "--forceCanManageTrue") {
        forceCanManageTrue = true
    }
    else if (val == "--syncROBLOSECURITYfromLauncher") {
        if (allowTCPLauncher || process.argv.includes("--disableTCP")) {
            if (process.argv.includes("-useAuth")) {
                console.log("\x1b[31m%s\x1b[0m", "<ERROR> -useAuth and --syncROBLOSECURITYfromLauncher can't be used together")
                process.exit(1)
            }
            else {
                checkROBLOSECURITY = true
            }
        }
        else {
            console.log("\x1b[31m%s\x1b[0m", "<ERROR> You can't contact the launcher as TCP communication is disabled by command line. Please remove --disableTCP from your command line and restart the server!")
        }
    }
    else if (val == "-disableDataPersistence") {
        enableDataPersistence = false
    }
    else if (val == "--verbose") {
        verbose = true
    }
    else if (val == "--syncAssetPacksfromLauncher") {
        getAssetViaTCP = true
    }
    else if (val.startsWith("-proxyURL=")) {
        console.log("\x1b[33m%s\x1b[0m", "<WARN> Proxies are usually not recommended as it could cause your account to be at risk of being compromised, we are not responsible for the damages of your account getting terminated/hacked. It's strongly recommended to use a proxy that you know well and is trusted by other people.")
        proxyUrl = val.slice(10)
    }
    else if (val == "--renderAvatar") {
        renderAvatar = true
    }
    else if (val.startsWith("-version=")) {
        clientVersion = val.slice(9)
    }
    else if (val.startsWith("-rbxsigVersion=")) {
        if (isNumeric(val.slice(15))) {
            rbxSigVersion = parseInt(val.slice(15))
        }
    }
    else if (val == "--useOldToolbox") {
        useOldToolbox = true
    }
    else if (val == "--insecure") {
        console.log("\x1b[33m%s\x1b[0m", "<WARN> You have ran the server with --insecure, TCP authentication will be disabled (in order to connect to 0.0.1335 and above, run the launcher with --disableTCPAuth). This is not recommended as security will suffer.")
        disableTCPAuth = true
    }
    else if (val == "--launcher") {
        launcher = true
    }
    else if (val == "--version" || val == "-v") {
        console.log("<INFO> RobloxAssetFixer version 0.0.1335 (node " + process.version + ", " + os.platform + ", " + process.arch + ")")
        process.exit(0)
    }
    else if (val == "--help" || val == "-h") {
        console.log("\r\n<INFO> Usage for RobloxAssetFixer:\r\n\r\n--help (-h) - To show the command line usages of this server\r\n-ROBLOSECURITY=\"roblosecurity\" - Set your ROBLOSECURITY (required for useAuth)\r\n-useAuth - Set the asset retrieval to use Roblox's servers that requires auth\r\n-username= - Set your player's username\r\n-userid= - Set your player's userid\r\n-accountUnder13 - Mark your account <13\r\n-r15 - Set your avatar to be R15\r\n-ip= - Set an IP to the server if you're joining (required for -joining)\r\n-joining - Mark the server as joining and make several functions connect to the host's server instead of simulating it (-ip required)\r\n-disableDataStore - Disable saving/loading of data via DataStore with RBDF\n-disableBadges - Disable saving badges with RBDF\r\n-disableFollowing - Disable saving followers with RBDF\r\n-rbdf=\"path\" - A path to a ReLive Datastore File\r\n-assetFromServer - Makes the asset link attempt to contact the local server you're joining, use Roblox's server as fallback (requires -ip and -joining)\r\n-disableNewSignature - use %DATA% instead of --rbxsig%DATA% (required for 2013M and older)\r\n-disableNewSignatureAsset - makes the format for script signing %ID% instead of --rbxassetid%ID%\r\n-disableOwnedAssets - Disables saving owned assets with RBDF\r\n-robux=amount - Set the amount of ROBUX you have.\r\n--disableTCP - Disables communication between the server and the launcher.\r\n-disableDataPersistence - Disables saving/loading data via Data Persistence with RBDF\r\n--allowUploadingFiles - Allows the server to update or create files in the uploads folder\r\n--verbose - Give more information about what's happening, helpful when troubleshooting!\r\n-version=clientversionhere - Use the client version to check on asset packs if it's compatible\r\n--syncAssetPacksfromLauncher - Syncs up asset packs from the launcher to use as retrieving assets (ReBlox 0.0.1330+)")
        process.exit(0)
    }
})

checkInternet().then((result) => {
    isInternetAvailable = result
    if (result == false && useAuth) {
        console.log("\x1b[33m%s\x1b[0m", "<WARN> It appears that you have no internet connection, disabling useAuth...")
        useAuth = false
    }
    else if (result && useAuth && isRobloxAvailable == false) {
        console.log("\x1b[33m%s\x1b[0m", "<WARN> It appears that you have an internet connection, however we're unable to contact Roblox's servers (most likely because of your ISP or your country's ban), disabling useAuth...")
        useAuth = false
    }
    else {
        if (checkROBLOSECURITY == true) getROBLOSECURITYfromLauncher(1)
    }
})

if (nodePatched == false) console.log("\x1b[33m%s\x1b[0m", "<WARN> The Node.js version you're using appears to be vulnerable to CVE-2026-111497. Please update your Node.js version to either above 22.23.4, 24.22.1, or 26.12.1.")
console.log("<INFO> Username: " + username)
console.log("<INFO> User ID: " + userId)
console.log("<INFO> Account Age: " + ((accountOver13) ? "13+" : "<13"))
console.log("<INFO> Avatar Type: " + ((avatarR15) ? "R15" : "R6"))
if (proxyUrl != "") console.log("<INFO> Proxy URL: " + proxyUrl)
if (checkROBLOSECURITY == false) console.log("<INFO> Using Auth: " + useAuth.toString())
if (joining && ip != "") console.log("<INFO> Server IP: " + ip)
if (verbose == true && debuglevel == 2) {
    console.log("<DEBUG> rbxsig Version: " + rbxSigVersion);
    console.log("<DEBUG> RBDF path: " + RBDFpath)
}
if (getAssetViaTCP) getListOfAssetPacks()

function removeItemOnce(arr, value) {
    var index = arr.indexOf(value);
    if (index > -1) {
        arr.splice(index, 1);
    }
    return arr;
}

function gzipChecker(data) {
    if (data != undefined && Buffer.isBuffer(data)) {
        try {
            zlib.gunzipSync(data)
            return true
        }
        catch (e) {
            return false
        }
    }
    else {
        return false
    }
}

function convertDateRangeToInt(dateRange) {
    if (typeof (dateRange) == "string") {
        switch (dateRange) {
            case "E": return 1;
            case "M": return 2;
            case "L": return 3;
            default: return 0
        }
    }
    else {
        return 0
    }
}
function getListOfAssetPacks() {
    if (allowTCPLauncher) {
        if (getAssetViaTCP == false) return

        var client
        if (disableTCPAuth == true) {
            client = new Socket()
        }
        else {
            client = new LauncherSocket()
        }

        var options = {
            host: "127.0.0.1",
            port: 50355
        }
        if (debuglevel == 2 && verbose == true) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connecting to 127.0.0.1:50355")
        }
        client.connect(options, () => {
            if (verbose == true) {
                if (debuglevel == 2) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connection to 127.0.0.1:50355 successful!")
                }
                else {
                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Connected to the launcher via TCP!")
                }
            }
            var assetList = ""
            var assetListRaw = ""
            var data = []
            client.on("data", (chunk) => {
                data.push(chunk)
            })

            client.on("end", async () => {
                if (gzipChecker(Buffer.concat(data))) {
                    assetList = zlib.gunzipSync(Buffer.concat(data)).toString("utf-8")
                }
                if (data.length < 8) {
                    assetListRaw = Buffer.concat(data).toString("utf-8")
                }
                if (assetListRaw != "invalid" && assetListRaw != "") {
                    Buffer.from(assetList, "base64").toString("utf8").split('|').forEach((dir) => {
                        if (filesystem.existsSync(dir)) {
                            var verified = false
                            filesystem.readdirSync(dir).forEach(async (file) => {
                                if (file.endsWith(".ini") == true) {
                                    var sigver = false
                                    const stream = filesystem.createReadStream(dir + "/" + file)
                                    const rl = readline.createInterface({
                                        input: stream,
                                        crlfDelay: Infinity
                                    })

                                    for await (const line of rl) {
                                        if (line == "[Reblox]") {
                                            sigver = true
                                        }
                                        else if (line.startsWith("Clients=")) {
                                            var client = line.slice(8)
                                            if (client.endsWith("+") == true && client.includes(',') == false) {
                                                if (isNumeric(client.slice(0, 4))) {
                                                    var year = parseInt(client.slice(0, 4))
                                                    var daterange = convertDateRangeToInt(client.slice(4, 5))
                                                    if (isNumeric(clientVersion.slice(0, 4))) {
                                                        var total = year + daterange
                                                        var year1 = parseInt(clientVersion.slice(0, 4))
                                                        var daterange1 = convertDateRangeToInt(clientVersion.slice(4, 5))

                                                        var total1 = year1 + daterange1
                                                        if (total1 >= total && year1 >= year || year1 > year) {
                                                            verified = sigver
                                                        }
                                                    }
                                                }
                                            }
                                            else if (client.endsWith("-") == true && client.includes(',') == false) {
                                                if (isNumeric(client.slice(0, 4))) {
                                                    var year = parseInt(client.slice(0, 4))
                                                    var daterange = convertDateRangeToInt(client.slice(4, 5))
                                                    if (isNumeric(clientVersion.slice(0, 4))) {
                                                        var total = year + daterange
                                                        var year1 = parseInt(clientVersion.slice(0, 4))
                                                        var daterange1 = convertDateRangeToInt(clientVersion.slice(4, 5))

                                                        var total1 = year1 + daterange1
                                                        if (total1 <= total && year1 <= year || year1 < year) {
                                                            verified = sigver
                                                        }
                                                    }
                                                }
                                            }
                                            else if (client.includes(',')) {
                                                var clientssplit = client.split(',')
                                                clientssplit.forEach((client1) => {
                                                    if (client1 == clientVersion) {
                                                        verified = sigver
                                                    }
                                                })
                                            }
                                            else if (client == "*") {
                                                verified = sigver
                                            }
                                            else if (client == clientVersion) {
                                                verified = sigver
                                            }
                                        }
                                    }
                                    stream.destroy()
                                    rl.close()
                                }
                                if (verified == true) {
                                    if (verbose == true && debuglevel == 2) {
                                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Adding " + dir + " to the list of asset packs to use...")
                                    }
                                    assetPackList.push(dir)
                                }
                            })
                        }
                    })
                    if (verbose) console.log("\x1b[34m%s\x1b[0m", "<INFO> Synced up the latest asset pack list!");
                }
                else {
                    if (verbose == true) {
                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Getting list of asset packs failed, you may experience assets failing to load.")
                    }
                }
            })
        })
        if (debuglevel == 2 && verbose == true) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending data to get asset pack list from launcher")
        }
        client.write(Buffer.concat([Buffer.from((276312498).toString(16), "hex"), Buffer.from("ASL", "utf8")]))
        if (debuglevel == 2 && verbose == true) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Ending writable stream to the server")
        }
        client.end()
    }
    else {
        console.log("\x1b[31m%s\x1b[0m", "<ERROR> You can't contact the launcher as TCP communication is disabled by command line. Please remove --disableTCP from your command line and restart the server!")
    }
}

function getROBLOSECURITYfromLauncher(times) {
    if (allowTCPLauncher) {
        if (checkROBLOSECURITY == true && isInternetAvailable == true && isRobloxAvailable == true) {
            if (times < 6) {
                var client
                if (disableTCPAuth == true) {
                    client = new Socket()
                }
                else {
                    client = new LauncherSocket()
                }

                var options = {
                    host: "127.0.0.1",
                    port: 50355
                }
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connecting to 127.0.0.1:50355")
                }
                client.connect(options, () => {
                    if (verbose == true) {
                        if (debuglevel == 2) {
                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connection to 127.0.0.1:50355 successful!")
                        }
                        else {
                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Connected to the launcher via TCP!")
                        }
                    }
                    var roblosecurityfromlauncher = ""
                    var rawText = ""
                    var data = []
                    client.on("data", (chunk) => {
                        data.push(chunk)
                    })

                    client.on("end", () => {
                        if (gzipChecker(Buffer.concat(data))) {
                            roblosecurityfromlauncher = zlib.gunzipSync(Buffer.concat(data)).toString("utf-8")
                        }
                        else {
                            rawText = Buffer.concat(data).toString("utf-8")
                        }
                        if (roblosecurityfromlauncher != undefined && Buffer.from(roblosecurityfromlauncher).toString("utf8").startsWith("_|WARNING:-DO-NOT-SHARE-THIS.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items.|")) {
                            ROBLOSECURITY = Buffer.from(roblosecurityfromlauncher).toString("utf8")
                            if (verbose) console.log("\x1b[34m%s\x1b[0m", "<INFO> Successfully synced ROBLOSECURITY with the launcher! Turning on useAuth...");
                            useAuth = true
                            if (debuglevel == 2 && verbose == true) {
                                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> useAuth is now true.")
                            }
                        }
                        else if (rawText == "invalid") {
                            if (debuglevel == 2 && verbose == true) {
                                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Attempt " + times + " of 5 failed, trying again...")
                            }
                            getROBLOSECURITYfromLauncher(times + 1)
                        }
                        else {
                            if (verbose) console.log("\x1b[31m%s\x1b[0m", "<ERROR> Received an invalid ROBLOSECURITY from the launcher!")
                        }
                    })
                })
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending data to get ROBLOSECURITY from launcher")
                }
                client.write(Buffer.concat([Buffer.from((276312498).toString(16), "hex"), Buffer.from("GRS", "utf8"), Buffer.from(getTimestamp(), "utf8")]))
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Ending writable stream to the server")
                }
                client.end()
            }
            else {
                console.log("\x1b[31m%s\x1b[0m", "<ERROR> We're unable to sync the ROBLOSECURITY! Check your date/time settings.")
            }
        }
    }
    else {
        console.log("\x1b[31m%s\x1b[0m", "<ERROR> You can't contact the launcher as TCP communication is disabled by command line. Please remove --disableTCP from your command line and restart the server!")
    }
}

async function generateJoinScript(isTeleport) {
    if (allowTCPLauncher) {
        if (filesystem.existsSync("./joinscript.txt")) {
            var oldjoinscript = filesystem.readFileSync("./joinscript.txt")
            try {
                var joinjson = JSON.parse(oldjoinscript);
                var client
                if (disableTCPAuth == true) {
                    client = new Socket()
                }
                else {
                    client = new LauncherSocket()
                }

                var options = {
                    host: "127.0.0.1",
                    port: 50355
                }
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connecting to 127.0.0.1:50355")
                }
                client.connect(options, () => {
                    if (verbose == true) {
                        if (debuglevel == 2) {
                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connection to 127.0.0.1:50355 successful!")
                        }
                        else {
                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Connected to the launcher via TCP!")
                        }
                    }
                    var dataresult = ""
                    var data = []
                    client.on("data", (chunk) => {
                        data.push(chunk)
                    })

                    client.on("end", () => {
                        dataresult = Buffer.concat(data).toString("utf-8")
                        if (dataresult == "200") {
                            if (verbose) console.log("\x1b[34m%s\x1b[0m", "<INFO> Successfully generated the joinscript for the client!");
                        }
                        else if (dataresult == "invalid") {
                            console.log("\x1b[33m%s\x1b[0m", "<WARN> RobloxAssetFixer is unable to send a request to generate a new joinscript, your client may not be able to join an auth-required server.")
                        }
                        else {
                            if (verbose) console.log("\x1b[31m%s\x1b[0m", "<ERROR> Unknown response from the server.")
                        }
                        return true;
                    })
                })
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending data to the launcher to generate the new joinscript...")
                }

                client.write(Buffer.concat([Buffer.from((276312498).toString(16), "hex"), Buffer.from("JSG\n" + joinjson["MachineAddress"] + "\n" + joinjson["ServerPort"] + "\n" + joinjson["UserId"] + "\n" + joinjson["UserName"] + "\n" + joinjson["PlaceId"] + "\n" + joinjson["MembershipType"] + "\n" + isTeleport + "\n" + (joinjson["CharacterAppearance"].includes("assetgame.reblox.zip") == false ? "true" : "false") + "\n" + rbxSigVersion, "utf8")]))
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Ending writable stream to the server")
                }
                client.end()
            }
            catch (err) {
                console.log("\x1b[33m%s\x1b[0m", "<WARN> Something went wrong while trying to generate a new joinscript, your client may not be able to join an auth-required server.")
                if (verbose) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Exception will be shown here:\n" + err)
                }
                return false;
            }
        }
        else {
            try {
                var client
                if (disableTCPAuth == true) {
                    client = new Socket()
                }
                else {
                    client = new LauncherSocket()
                }

                var options = {
                    host: "127.0.0.1",
                    port: 50355
                }
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connecting to 127.0.0.1:50355")
                }
                client.connect(options, () => {
                    if (verbose == true) {
                        if (debuglevel == 2) {
                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connection to 127.0.0.1:50355 successful!")
                        }
                        else {
                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Connected to the launcher via TCP!")
                        }
                    }
                    var dataresult = ""
                    var data = []
                    client.on("data", (chunk) => {
                        data.push(chunk)
                    })

                    client.on("end", () => {
                        dataresult = Buffer.concat(data).toString("utf-8")
                        if (dataresult == "200") {
                            if (verbose) console.log("\x1b[34m%s\x1b[0m", "<INFO> Successfully generated the joinscript for the client!");
                        }
                        else if (dataresult == "invalid") {
                            console.log("\x1b[34m%s\x1b[0m", "<WARN> RobloxAssetFixer is unable to send a request to generate a new joinscript, your client may not be able to join a auth-required server.")
                        }
                        else {
                            if (verbose) console.log("\x1b[31m%s\x1b[0m", "<ERROR> Unknown response from the server.")
                        }
                        return true;
                    })
                })
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending data to the launcher to generate the new joinscript...")
                }

                client.write(Buffer.concat([Buffer.from((276312498).toString(16), "hex"), Buffer.from("JSG\n" + (joining ? ip : "127.0.0.1") + "\n" + 53640 + "\n" + userId + "\n" + username + "\n" + 1818 + "\nfalse\n" + rbxSigVersion, "utf8")]))
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Ending writable stream to the server")
                }
                client.end()
            }
            catch {
                console.log("\x1b[34m%s\x1b[0m", "<WARN> RobloxAssetFixer is unable to send a request to generate a new joinscript, your client may not be able to join a auth-required server.")
                return false;
            }
        }
    }
    else {
        console.log("\x1b[31m%s\x1b[0m", "<ERROR> You can't contact the launcher as TCP communication is disabled by command line. Please remove --disableTCP from your command line and restart the server!")
    }
}

function getTimestamp() {
    var date = new Date(Date.now())

    return date.getUTCFullYear().toString().padEnd(4, "0") + (date.getUTCMonth() + 1).toString().padStart(2, "0") + date.getUTCDate().toString().padStart(2, 0) + date.getUTCHours().toString().padStart(2, "0") + date.getUTCMinutes().toString().padStart(2, "0") + date.getUTCSeconds().toString().padStart(2, "0")
}

if (verbose) { app.use((req, res, next) => { console.log("\x1b[32m%s\x1b[0m", "<INFO> " + req.ip + " requested: \"" + req.protocol + "://" + req.get("host") + req.originalUrl + "\" (" + req.method + ")"); next(); }) }

function randomUUID() {
    return crypto.randomBytes(4).toString("hex") + "-" + crypto.randomBytes(2).toString("hex") + "-" + crypto.randomBytes(2).toString("hex") + "-" + crypto.randomBytes(2).toString("hex") + "-" + crypto.randomBytes(6).toString("hex")
}

async function checkInternet() {
    //It's kinda hacky and weird, but hey! At least it works.
    try {
        var result = false
        await new Promise((resolve, reject) => {

            const options = {
                host: "gstatic.com",
                path: "/generate_204",
                port: 443,
                method: "GET",
                timeout: 4000
            }

            const req1 = https.request(options, (res) => {

                const options2 = {
                    host: (proxyUrl != "" ? "assetdelivery." + proxyUrl : "assetdelivery.roblox.com"),
                    path: "/",
                    port: 443,
                    method: "GET",
                    timeout: 4000
                }

                const req2 = https.request(options2, (res1) => {
                    isRobloxAvailable = true
                    result = true
                    if (verbose == true && debuglevel == 2) {
                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> ROBLOX internet test passed! Setting isRobloxAvailable to true.")
                    }
                    resolve()

                })
                req2.on("error", () => {
                    isRobloxAvailable = false
                    result = true
                    if (verbose == true && debuglevel == 2) {
                        console.log("\x1b[33m%s\x1b[0m", "<DEBUG> ROBLOX internet test failed! Keeping isRobloxAvailable to false.")
                    }
                    resolve()
                })
                req2.end()
            })
            req1.on("error", () => {
                result = false
                if (verbose == true && debuglevel == 2) {
                    console.log("\x1b[33m%s\x1b[0m", "<DEBUG> Internet test failed! Keeping result to false.")
                }
                resolve()
            })

            req1.end()
        })

        return result
    } catch {
        return false;
    }
}

function getAsset(id, deflate, acceptEncoders, callback) {
    try {
        id = id.trim()
        if (id.includes("www.roblox.com")) id = id.toLowerCase().replace("http://www.roblox.com/asset/?id=", "");
        if (id.includes("www.reblox.zip")) id = id.toLowerCase().replace("http://www.reblox.zip/asset/?id=", "");
        if (notWorkingAssetIds.indexOf(id) > -1) {
            console.log("\x1b[33m%s\x1b[0m", "<WARN> Ignoring asset " + id + " assuming it's broken at this moment.")
            return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}", false])
        } else {
            if (useAuth == false && isRobloxAvailable == true) {
                const options = {
                    host: (proxyUrl != "" ? "assetdelivery." + proxyUrl : "assetdelivery.roblox.com"),
                    port: 443,
                    path: "/v1/assetId/" + id,
                    method: "GET",
                    headers: {
                        "User-Agent": "RobloxStudio/WinInet"
                    }
                }

                https.get(options, function (res) {
                    res.setEncoding("utf8")

                    var result = ""
                    res.on("data", (chunk) => {
                        result += chunk
                    })

                    res.on("end", () => {
                        const jsonresult = JSON.parse(result)

                        if (jsonresult["location"] != undefined) {
                            const splitted = jsonresult["location"].split('/', 3)

                            const options2 = {
                                host: splitted[2],
                                port: 443,
                                path: jsonresult["location"].replace("https://" + splitted[2], ""),
                                method: "GET",
                                headers: {
                                    "Accept-Encoding": acceptEncoders
                                }
                            }

                            https.get(options2, (res1) => {
                                var data = [], output

                                if (res1.headers["content-encoding"] == "gzip" && deflate == false) {
                                    if (verbose) {
                                        if (debuglevel == 2) {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from assetdelivery.roblox.com")
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Compression type: gzip")
                                        }
                                        else {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from AssetDelivery API (gzip compression)")
                                        }
                                    } else console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Roblox server");
                                    const gzip = zlib.createGunzip()
                                    res1.pipe(gzip)
                                    output = gzip
                                }
                                else if (res.headers["content-encoding"] == "deflate" && deflate == false) {
                                    if (verbose) {
                                        if (debuglevel == 2) {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from assetdelivery.roblox.com")
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Compression type: deflate")
                                        }
                                        else {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from AssetDelivery API (deflate compression)")
                                        }
                                    } else console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Roblox server");
                                    const deflate = zlib.createDeflate()
                                    res1.pipe(deflate)
                                    output = deflate
                                }
                                else {
                                    if (verbose) {
                                        if (debuglevel == 2) {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from assetdelivery.roblox.com")
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Compression type: " + res1.headers["content-encoding"])
                                        }
                                        else {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from AssetDelivery API")
                                        }
                                    } else console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Roblox server");
                                    output = res1
                                }

                                output.on("data", (chunk) => {
                                    data.push(chunk)
                                })

                                output.on("end", () => {
                                    const buffer = Buffer.concat(data)

                                    if (debuglevel == 2 && verbose == true) {
                                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Status code: " + res3.statusCode)
                                        if (res3.statusCode != 200) {
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Body: " + buffer.toString("utf8"))
                                        }
                                    }
                                    if (jsonresult["assetTypeId"] != undefined && jsonresult["assetTypeId"] == 13) {
                                        if (debuglevel == 2 && verbose == true) {
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Content checked as decal, getting image ID... ")
                                        }
                                        const buffertext = data.toString()
                                        const regex = new RegExp("<url>.*(\?id=)(\d+)(.*?)<\/url>")
                                        const match = regex.exec(buffertext)

                                        if (match != null && match.length > 0) {
                                            if (debuglevel == 2 && verbose == true) {
                                                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Extracted image ID: " + match[2])
                                            }
                                            getAsset(match[2], deflate, acceptEncoders, function (data1) {
                                                if (debuglevel == 2 && verbose == true) {
                                                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Received data from getAsset(), sending decal as image...")
                                                }
                                                return callback(data1)
                                            })
                                        }
                                        else {
                                            if (debuglevel == 2 && verbose == true) {
                                                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Image ID not found in the decal, sending an error as a response")
                                            }
                                            return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}", false])
                                        }
                                    }
                                    else {
                                        if (debuglevel == 2 && verbose == true) {
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending buffer to the function that called getAsset()")
                                        }
                                        if (saveFile) {
                                            var bufferParsed = deflate == false ? buffer : (res1.headers["content-encoding"] == "gzip" ? zlib.gunzipSync(buffer) : buffer)
                                            if (filesystem.existsSync("./saved") == false) filesystem.mkdirSync("./saved")
                                            if (jsonresult["assetTypeId"] == 1) {
                                                filesystem.writeFileSync("./saved/" + id + ".png", bufferParsed)
                                            }
                                            else if ([2, 8, 10, 11, 12, 13, 17, 18, 19, 24, 27, 28, 29, 30, 31, 40].includes(jsonresult["assetTypeId"])) {
                                                filesystem.writeFileSync("./saved/" + id + ".rbxm", bufferParsed)
                                            }
                                            else if (jsonresult["assetTypeId"] == 5) {
                                                filesystem.writeFileSync("./saved/" + id + ".lua", bufferParsed)
                                            }
                                            else if (jsonresult["assetTypeId"] == 3) {
                                                if ((bufferParsed[0] == 0xFF && bufferParsed[1] == 0xFB) || (bufferParsed[0] == 0xFF && bufferParsed[1] == 0xF3) || (bufferParsed[0] == 0xFF && bufferParsed[1] == 0xF2) || (bufferParsed[0] == 0x49 && bufferParsed[1] == 0x44 && bufferParsed[2] == 0x33)) {
                                                    filesystem.writeFileSync("./saved/" + id + ".mp3", bufferParsed)
                                                }
                                                else if (bufferParsed[0] == 0x4F && bufferParsed[1] == 0x67 && bufferParsed[2] == 0x67 && bufferParsed[3] == 0x53) {
                                                    filesystem.writeFileSync("./saved/" + id + ".ogg", bufferParsed)
                                                }
                                                else {
                                                    filesystem.writeFileSync("./saved/" + id + ".bin", bufferParsed)
                                                }
                                            }
                                            else if (jsonresult["assetTypeId"] == 9) {
                                                filesystem.writeFileSync("./saved/" + id + ".rbxl", bufferParsed)
                                            }
                                            else if (jsonresult["assetTypeId"] == 4) {
                                                filesystem.writeFileSync("./saved/" + id + ".mesh", bufferParsed)
                                            }
                                            else {
                                                filesystem.writeFileSync("./saved/" + id + ".bin", bufferParsed)
                                            }
                                        }
                                        return callback([buffer, res1.headers["content-encoding"] != undefined && (res1.headers["content-encoding"].includes("gzip") || res1.headers["content-encoding"].includes("deflate")), res1.headers["content-encoding"] != undefined ? res1.headers["content-encoding"] : ""])
                                    }
                                })
                            }).on("error", () => {
                                console.log("\x1b[31m%s\x1b[0m", "<ERROR> Something went wrong whlie trying to contact the Roblox server!")
                                return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}", false])
                            })
                        }
                        else {
                            if (verbose) console.log("\x1b[33m%s\x1b[0m", "<WARN> AssetDelivery attempt failed without auth, decals will only be supported.");
                            const options2 = {
                                host: (proxyUrl != "" ? "apis." + proxyUrl : "apis.roblox.com"),
                                port: 443,
                                path: "/toolbox-service/v2/assets/" + id,
                                method: "GET"
                            }
                            https.get(options2, (res1) => {
                                var result = ""

                                res1.setEncoding("utf8")

                                res1.on("data", (chunk) => {
                                    result += chunk
                                })

                                res1.on("end", () => {
                                    var parsedJSON = JSON.parse(result)

                                    if (parsedJSON["asset"] != undefined) {
                                        if (parsedJSON["asset"]["assetTypeId"] == 13) {
                                            const options3 = {
                                                host: (proxyUrl != "" ? "thumbnails." + proxyUrl : "thumbnails.roblox.com"),
                                                port: 443,
                                                path: "/v1/assets?assetIds=" + id + "&returnPolicy=PlaceHolder&size=700x700&format=Png&isCircular=false",
                                                method: "GET"
                                            }

                                            https.get(options3, (res2) => {
                                                var result = ""

                                                res2.setEncoding("utf8")

                                                res2.on("data", (chunk) => {
                                                    result += chunk
                                                })

                                                res2.on("end", () => {
                                                    const parsedThumbnails = JSON.parse(result)

                                                    if (parsedThumbnails["data"].length > 0) {
                                                        const splitted = parsedThumbnails["data"][0]["imageUrl"].split('/', 3)
                                                        const options4 = {
                                                            host: splitted[2],
                                                            port: 443,
                                                            path: parsedThumbnails["data"][0]["imageUrl"].replace("https://" + splitted[2], ""),
                                                            method: "GET",
                                                            headers: {
                                                                "Accept-Encoding": acceptEncoders
                                                            }
                                                        }

                                                        https.get(options4, (res3) => {
                                                            var data = [], output

                                                            if (res3.headers["content-encoding"] == "gzip" && deflate == false) {
                                                                if (verbose) {
                                                                    if (debuglevel == 2) {
                                                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from thumbnails.roblox.com")
                                                                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Compression type: gzip")
                                                                    }
                                                                    else {
                                                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Thumbnails API (gzip compression)")
                                                                    }
                                                                } else console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Roblox server");
                                                                const gzip = zlib.createGunzip()
                                                                res3.pipe(gzip)
                                                                output = gzip
                                                            }
                                                            else if (res3.headers["content-encoding"] == "deflate" && deflate == false) {
                                                                if (verbose) {
                                                                    if (debuglevel == 2) {
                                                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from thumbnails.roblox.com")
                                                                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Compression type: deflate")
                                                                    }
                                                                    else {
                                                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Thumbnails API (deflate compression)")
                                                                    }
                                                                } else console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Roblox server");
                                                                const deflate = zlib.createDeflate()
                                                                res3.pipe(deflate)
                                                                output = deflate
                                                            }
                                                            else {
                                                                if (verbose) {
                                                                    if (debuglevel == 2) {
                                                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from thumbnails.roblox.com")
                                                                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Compression type: " + res2.headers["content-encoding"])
                                                                    }
                                                                    else {
                                                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Thumbnails API")
                                                                    }
                                                                } else console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Roblox server");
                                                                output = res3
                                                            }

                                                            output.on("data", (chunk) => {
                                                                data.push(chunk)
                                                            })

                                                            output.on("end", () => {
                                                                const buffer = Buffer.concat(data)
                                                                if (debuglevel == 2 && verbose == true) {
                                                                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Status code: " + res3.statusCode)
                                                                    if (res3.statusCode != 200) {
                                                                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Body: " + buffer.toString("utf8"))
                                                                    }
                                                                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending buffer to the function that called getAsset()")
                                                                }
                                                                return callback([buffer, res3.headers["content-encoding"] != undefined && (res3.headers["content-encoding"].includes("gzip") || res3.headers["content-encoding"].includes("deflate")), res3.headers["content-encoding"] != undefined ? res3.headers["content-encoding"] : ""])
                                                            })
                                                        })
                                                    }
                                                    else {
                                                        return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}", false])
                                                    }
                                                })
                                            })
                                        }
                                        else {
                                            return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}", false])
                                        }
                                    }
                                    else {
                                        return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}", false])
                                    }
                                })
                            })
                        }
                    })
                }).on("error", (err) => {
                    console.log("\x1b[31m%s\x1b[0m", "<ERROR> Something went wrong while trying to get the asset for " + id + " (" + err.code + ")")
                    return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}", false])
                })
            }
            else if (isRobloxAvailable == false) {
                console.log("\x1b[31m%s\x1b[0m", "<ERROR> You can't download assets while the server is in offline mode! Please restart the server once you're connected to the internet.")
                return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}", false])
            }
            else if (useAuth == true && isRobloxAvailable == true) {
                const options = {
                    host: (proxyUrl != "" ? "assetdelivery." + proxyUrl : "assetdelivery.roblox.com"),
                    port: 443,
                    path: "/v1/assetId/" + id,
                    method: "GET",
                    headers: {
                        "Cookie": ".ROBLOSECURITY=" + ROBLOSECURITY,
                        "User-Agent": "RobloxStudio/WinInet"
                    }
                }

                https.get(options, (res) => {
                    res.setEncoding("utf8")

                    var result = ""
                    res.on("data", (chunk) => {
                        result += chunk
                    })

                    res.on("end", () => {

                        if (res.headers["set-cookie"] != undefined) {
                            var regex1 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)(;)")
                            var match = regex1.exec(res.headers["set-cookie"])
                            if (match.length > 0) {
                                ROBLOSECURITY = match[1].concat(match[2]).split(';')[0]
                                changeROBLOSECURITYOnLauncher(match[1].concat(match[2]).split(';')[0])
                            }
                        }

                        const jsonresult = JSON.parse(result)

                        if (jsonresult["location"] != undefined) {
                            const splitted = jsonresult["location"].split('/', 3)

                            const options2 = {
                                host: splitted[2],
                                port: 443,
                                path: jsonresult["location"].replace("https://" + splitted[2], ""),
                                method: "GET",
                                headers: {
                                    "Accept-Encoding": acceptEncoders
                                }
                            }

                            https.get(options2, (res1) => {
                                var data = [], output

                                if (res1.headers["content-encoding"] == "gzip" && deflate == false) {
                                    if (verbose) {
                                        if (debuglevel == 2) {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from assetdelivery.roblox.com")
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Compression type: gzip")
                                        }
                                        else {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from AssetDelivery API (gzip compression)")
                                        }
                                    } else console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Roblox server");
                                    const gzip = zlib.createGunzip()
                                    res1.pipe(gzip)
                                    output = gzip
                                }
                                else if (res1.headers["content-encoding"] == "deflate" && deflate == false) {
                                    if (verbose) {
                                        if (debuglevel == 2) {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from assetdelivery.roblox.com")
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Compression type: deflate")
                                        }
                                        else {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from AssetDelivery API (deflate compression)")
                                        }
                                    } else console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Roblox server");
                                    const deflate = zlib.createDeflate()
                                    res1.pipe(deflate)
                                    output = deflate
                                }
                                else {
                                    if (verbose) {
                                        if (debuglevel == 2) {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from assetdelivery.roblox.com")
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Compression type: " + res1.headers["content-encoding"])
                                        }
                                        else {
                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from AssetDelivery API")
                                        }
                                    } else console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + id + " from Roblox server");
                                    output = res1
                                }

                                output.on("data", (chunk) => {
                                    data.push(chunk)
                                })

                                output.on("end", () => {
                                    const buffer = Buffer.concat(data)

                                    if (debuglevel == 2 && verbose == true) {
                                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Status code: " + res1.statusCode)
                                        if (res1.statusCode != 200) {
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Body: " + buffer.toString("utf8"))
                                        }
                                    }
                                    if (jsonresult["assetTypeId"] != undefined && jsonresult["assetTypeId"] == 13) {
                                        if (debuglevel == 2 && verbose == true) {
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Content checked as decal, getting image ID... ")
                                        }
                                        const buffertext = data.toString()
                                        const regex = new RegExp("<url>.*(\?id=)(\d+)(.*?)<\/url>")
                                        const match = regex.exec(buffertext)

                                        if (match != null && match.length > 0) {
                                            if (debuglevel == 2 && verbose == true) {
                                                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Extracted image ID: " + match[2])
                                            }
                                            getAsset(match[2], deflate, acceptEncoders, function (data1) {
                                                if (debuglevel == 2 && verbose == true) {
                                                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Received data from getAsset(), sending decal as image...")
                                                }
                                                return callback(data1)
                                            })
                                        }
                                        else {
                                            if (debuglevel == 2 && verbose == true) {
                                                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Image ID not found in the decal, sending an error as a response")
                                            }
                                            return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}", false])
                                        }
                                    }
                                    else {
                                        if (debuglevel == 2 && verbose == true) {
                                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending buffer to the function that called getAsset()")
                                        }
                                        if (saveFile) {
                                            var bufferParsed = deflate == false ? buffer : (res1.headers["content-encoding"] == "gzip" ? zlib.gunzipSync(buffer) : buffer)
                                            if (filesystem.existsSync("./saved") == false) filesystem.mkdirSync("./saved")
                                            if (jsonresult["assetTypeId"] == 1) {
                                                filesystem.writeFileSync("./saved/" + id + ".png", bufferParsed)
                                            }
                                            else if ([2, 8, 10, 11, 12, 13, 17, 18, 19, 24, 27, 28, 29, 30, 31, 40].includes(jsonresult["assetTypeId"])) {
                                                filesystem.writeFileSync("./saved/" + id + ".rbxm", bufferParsed)
                                            }
                                            else if (jsonresult["assetTypeId"] == 5) {
                                                filesystem.writeFileSync("./saved/" + id + ".lua", bufferParsed)
                                            }
                                            else if (jsonresult["assetTypeId"] == 3) {
                                                if ((bufferParsed[0] == 0xFF && bufferParsed[1] == 0xFB) || (bufferParsed[0] == 0xFF && bufferParsed[1] == 0xF3) || (bufferParsed[0] == 0xFF && bufferParsed[1] == 0xF2) || (bufferParsed[0] == 0x49 && bufferParsed[1] == 0x44 && bufferParsed[2] == 0x33)) {
                                                    filesystem.writeFileSync("./saved/" + id + ".mp3", bufferParsed)
                                                }
                                                else if (bufferParsed[0] == 0x4F && bufferParsed[1] == 0x67 && bufferParsed[2] == 0x67 && bufferParsed[3] == 0x53) {
                                                    filesystem.writeFileSync("./saved/" + id + ".ogg", bufferParsed)
                                                }
                                                else {
                                                    filesystem.writeFileSync("./saved/" + id + ".bin", bufferParsed)
                                                }
                                            }
                                            else if (jsonresult["assetTypeId"] == 9) {
                                                filesystem.writeFileSync("./saved/" + id + ".rbxl", bufferParsed)
                                            }
                                            else if (jsonresult["assetTypeId"] == 4) {
                                                filesystem.writeFileSync("./saved/" + id + ".mesh", bufferParsed)
                                            }
                                            else {
                                                filesystem.writeFileSync("./saved/" + id + ".bin", bufferParsed)
                                            }
                                        }
                                        return callback([buffer, res1.headers["content-encoding"] != undefined && (res1.headers["content-encoding"].includes("gzip") || res1.headers["content-encoding"].includes("deflate")), res1.headers["content-encoding"] != undefined ? res1.headers["content-encoding"] : ""])
                                    }
                                })
                            }).on("error", () => {
                                console.log("\x1b[31m%s\x1b[0m", "<ERROR> Something went wrong whlie trying to contact the Roblox server!")
                                return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}", false])
                            })
                        }
                        else {
                            if (jsonresult["errors"] != undefined) {
                                if (jsonresult["errors"][0]["message"] != "Too many requests") {
                                    if (debuglevel == 2 && verbose == true) {
                                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Adding " + id + " to the list to not be attempted (Restart the server if this is a valid ID and you have access to it).")
                                    }
                                    notWorkingAssetIds.push(id)
                                }
                            }
                            return callback([result, false])
                        }
                    })
                }).on("error", (err) => {
                    console.log("\x1b[31m%s\x1b[0m", "<ERROR> Something went wrong while trying to get the asset for " + id + " (" + err.code + ")")
                    return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}"], false)
                })
            }
        }
    }
    catch {
        console.log("\x1b[31m%s\x1b[0m", "<ERROR> Something went wrong when trying to download asset " + id + " from the Roblox server!")
        return callback(["{\"errors\":[{\"code\":0,\"message\":\"Something went wrong\"}]}"], false)
    }
}
app.get("/", (req, res) => {
    res.send("OK")
})

app.get("/games", (req, res) => {
    res.send("OK")
})
app.get("/favicon.ico", (req, res) => {
    if (filesystem.existsSync("./favicon.ico")) {
        res.setHeader("Content-Type", "image/x-icon")
        res.status(200).send(filesystem.readFileSync("./favicon.ico"))
    }
    else res.status(404).end();
})

function makeid(length) {
    var result = '';
    var characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    var charactersLength = characters.length;
    for (var i = 0; i < length; i++) {
        result += characters.charAt(Math.floor(Math.random() * charactersLength));
    }
    return result;
}

function calculateDuplicateFiles(name, dirName) {
    if (typeof (name) == "string" && typeof (dirName) == "string" && duplicateBool != false) {
        if (duplicateAssetIds.length > 0) {
            if (duplicateAssetIds.includes(name)) {
                return 2
            }
            else {
                return 1
            }
        }
        else {
            if (filesystem.existsSync(dirName)) {
                var count = 0
                var lastfilename = ""
                filesystem.readdirSync(dirName).forEach((file) => {
                    var splitted = file.split('.')
                    if (splitted[0] == name) {
                        count++
                    }
                    if (lastfilename == splitted[0] && duplicateAssetIds.includes(splitted[0]) == false) duplicateAssetIds.push(splitted[0])
                    lastfilename = splitted[0]
                })
                if (duplicateAssetIds.length > 0) duplicateBool = true; else duplicateBool = false;
                return count
            }
            else {
                return 0
            }
        }
    }
    else {
        return 0
    }
}


async function checkRBDFFormat(path) {
    if (path != undefined) {
        if (filesystem.existsSync(path)) {
            var data = filesystem.readFileSync(path)
            if (data[0] == 0x52 && data[1] == 0x42 && data[2] == 0x44 && data[3] == 0x46) {
                if (parseInt(data[4].toString(16).padStart(2, 0) + data[5].toString(16).padStart(2, 0) + data[6].toString(16).padStart(2, 0) + data[7].toString(16).padStart(2, 0), 16) == 293712399) {
                    return "binary"
                }
                else {
                    return "text"
                }
            }
            else {
                return "invalid"
            }
            data = null
        }
    }
    else {
        if (filesystem.existsSync(RBDFpath)) {
            var data = filesystem.readFileSync(RBDFpath)
            if (data[0] == 0x52 && data[1] == 0x42 && data[2] == 0x44 && data[3] == 0x46) {
                if (parseInt(data[4].toString(16).padStart(2, 0) + data[5].toString(16).padStart(2, 0) + data[6].toString(16).padStart(2, 0) + data[7].toString(16).padStart(2, 0), 16) == 293712399) {
                    return "binary"
                }
                else {
                    return "text"
                }
            }
            else {
                return "invalid"
            }
            data = null
        }
    }
}

app.get("/asset", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    var assetfound = false
    var assetfound1 = false
    var targetId = req.query.id || req.query.ID || req.query.assetversionid
    if (isNumeric(targetId)) {
        var duplicatecount = 0
        filesystem.readdirSync("./uploads").forEach(file => {
            var splitted = file.split('.')
            if (splitted[0] == targetId.toString().trim()) {
                if (verbose) {
                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from uploads folder (Asset)")
                }

                res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                if (file.endsWith(".lua")) {
                    res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from((useNewSignatureAssetFormat ? "\r\n--rbxassetid%" + targetId + "%\r\n" : "%" + targetId + "%\r\n"), "utf8") + filesystem.readFileSync("./uploads/" + file), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + (useNewSignatureAssetFormat ? "%\r\n--rbxassetid%" + targetId + "%\r\n" : "%\r\n%" + targetId + "%\r\n") + filesystem.readFileSync("./uploads/" + file, "utf8"))
                }
                else {
                    if (file.endsWith(".rbxl") || file.endsWith(".rbxlx")) {
                        if (req.ip.endsWith("127.0.0.1") || req.ip == "::1") {
                            res.status(200).send(filesystem.readFileSync("./uploads/" + file))
                        }
                        else {
                            res.status(403).send("{\"errors\": [{\"code\":409, \"message\":\"User is not authorized to access Asset.\"}], \"isArchived\": false, \"assetTypeId\": 0, \"isRecordable\": false}")
                        }
                    }
                    else {
                        res.status(200).send(filesystem.readFileSync("./uploads/" + file))
                    }
                }
                assetfound1 = true
                return
            }
        })
        if (assetfound1 == false) {
            filesystem.readdirSync(assetfolder).forEach(file => {
                var splitted = file.split('.')
                if (splitted[0] == targetId.toString().trim()) {
                    if (verbose) {
                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from asset folder (Asset)")
                    }

                    if (calculateDuplicateFiles(splitted[0], assetfolder) > 1) {
                        if (duplicatecount == 0 && (splitted[1] == "png" || splitted[1] == "jpg" || splitted[1] == "jpeg" || splitted[1] == "bmp")) {
                            duplicatecount++
                            //do nothing for christ sake
                        }
                        else {
                            res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                            if (file.endsWith(".lua")) {
                                res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from((useNewSignatureAssetFormat ? "\r\n--rbxassetid%" + targetId + "%\r\n" : "%" + targetId + "%\r\n"), "utf8") + filesystem.readFileSync(assetfolder + "/" + file), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + (useNewSignatureAssetFormat ? "%\r\n--rbxassetid%" + targetId + "%\r\n" : "%\r\n%" + targetId + "%\r\n") + filesystem.readFileSync(assetfolder + "/" + file, "utf8"))
                            }
                            else {
                                if (file.endsWith(".rbxl") || file.endsWith(".rbxlx")) {
                                    if (req.ip.endsWith("127.0.0.1") || req.ip == "::1") {
                                        res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                                    }
                                    else {
                                        res.status(403).send("{\"errors\": [{\"code\":409, \"message\":\"User is not authorized to access Asset.\"}], \"isArchived\": false, \"assetTypeId\": 0, \"isRecordable\": false}")
                                    }
                                }
                                else {
                                    res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                                }
                            }
                            assetfound = true
                            return
                        }
                    }
                    else {
                        res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                        if (file.endsWith(".lua")) {
                            res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from((useNewSignatureAssetFormat ? "\r\n--rbxassetid%" + targetId + "%\r\n" : "%" + targetId + "%\r\n"), "utf8") + filesystem.readFileSync(assetfolder + "/" + file), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + (useNewSignatureAssetFormat ? "%\r\n--rbxassetid%" + targetId + "%\r\n" : "%\r\n%" + targetId + "%\r\n") + filesystem.readFileSync(assetfolder + "/" + file, "utf8"))
                        }
                        else {
                            if (file.endsWith(".rbxl") || file.endsWith(".rbxlx")) {
                                if (req.ip.endsWith("127.0.0.1") || req.ip == "::1") {
                                    res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                                }
                                else {
                                    res.status(403).send("{\"errors\": [{\"code\":409, \"message\":\"User is not authorized to access Asset.\"}], \"isArchived\": false, \"assetTypeId\": 0, \"isRecordable\": false}")
                                }
                            }
                            else {
                                res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                            }
                        }
                        assetfound = true
                        return
                    }

                }
            })
            assetPackList.forEach((pathAsset) => {
                if (assetfound == false) {
                    filesystem.readdirSync(pathAsset).forEach(file => {
                        var splitted = file.split('.')
                        if (splitted[0] == targetId.toString().trim()) {
                            if (verbose) {
                                console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from an asset pack (Asset)")
                            }

                            if (calculateDuplicateFiles(splitted[0], pathAsset) > 1) {
                                if (duplicatecount == 0 && (splitted[1] == "png" || splitted[1] == "jpg" || splitted[1] == "jpeg" || splitted[1] == "bmp")) {
                                    duplicatecount++
                                    //do nothing for christ sake
                                }
                                else {
                                    res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                                    if (file.endsWith(".lua")) {
                                        res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from((useNewSignatureAssetFormat ? "\r\n--rbxassetid%" + targetId + "%\r\n" : "%" + targetId + "%\r\n"), "utf8") + filesystem.readFileSync(pathAsset + "/" + file), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + (useNewSignatureAssetFormat ? "%\r\n--rbxassetid%" + targetId + "%\r\n" : "%\r\n%" + targetId + "%\r\n") + filesystem.readFileSync(pathAsset + "/" + file, "utf8"))
                                    }
                                    else {
                                        if (file.endsWith(".rbxl") || file.endsWith(".rbxlx")) {
                                            if (req.ip.endsWith("127.0.0.1") || req.ip == "::1") {
                                                res.status(200).send(filesystem.readFileSync(pathAsset + "/" + file))
                                            }
                                            else {
                                                res.status(403).send("{\"errors\": [{\"code\":409, \"message\":\"User is not authorized to access Asset.\"}], \"isArchived\": false, \"assetTypeId\": 0, \"isRecordable\": false}")
                                            }
                                        }
                                        else {
                                            res.status(200).send(filesystem.readFileSync(pathAsset + "/" + file))
                                        }
                                    }
                                    assetfound = true
                                    return
                                }
                            }
                            else {
                                res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                                if (file.endsWith(".lua")) {
                                    res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from((useNewSignatureAssetFormat ? "\r\n--rbxassetid%" + targetId + "%\r\n" : "%" + targetId + "%\r\n"), "utf8") + filesystem.readFileSync(pathAsset + "/" + file), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + (useNewSignatureAssetFormat ? "%\r\n--rbxassetid%" + targetId + "%\r\n" : "%\r\n%" + targetId + "%\r\n") + filesystem.readFileSync(pathAsset + "/" + file, "utf8"))
                                }
                                else {
                                    if (file.endsWith(".rbxl") || file.endsWith(".rbxlx")) {
                                        if (req.ip.endsWith("127.0.0.1") || req.ip == "::1") {
                                            res.status(200).send(filesystem.readFileSync(pathAsset + "/" + file))
                                        }
                                        else {
                                            res.status(403).send("{\"errors\": [{\"code\":409, \"message\":\"User is not authorized to access Asset.\"}], \"isArchived\": false, \"assetTypeId\": 0, \"isRecordable\": false}")
                                        }
                                    }
                                    else {
                                        res.status(200).send(filesystem.readFileSync(pathAsset + "/" + file))
                                    }
                                }
                                assetfound = true
                                return
                            }
                        }
                    })
                }
            })
            if (assetfound == false) {
                res.setHeader("Content-disposition", "attachment; filename=\"" + targetId + "\"")
                if (assetsFromServer && joining) {
                    try {
                        var options = {
                            host: ip,
                            port: 80,
                            path: "/asset?id=" + targetId,
                            method: "GET",
                            headers: req.headers
                        }

                        http.get(options, (res1) => {
                            var data = [], output
                            if (res1.headers["content-encoding"] == 'gzip') {
                                if (verbose) {
                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from local server (Asset) [gzip compression]")
                                }
                                var gzip = zlib.createGunzip()
                                res1.pipe(gzip)
                                output = gzip
                            }
                            else if (res1.headers["content-encoding"] == 'deflate') {
                                if (verbose) {
                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from local server (Asset) [deflate compression]")
                                }
                                var deflate = zlib.createDeflate()
                                res1.pipe(deflate)
                                output = deflate
                            }
                            else {
                                if (verbose) {
                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from local server (Asset)")
                                }
                                output = res1
                            }
                            output.on("data", (chunk) => {
                                data.push(chunk)
                            })
                            output.on("end", () => {
                                var buffer = Buffer.concat(data)
                                if (buffer.length < 60) {
                                    if (buffer.toString().startsWith("{\"errors\"")) {
                                        getAsset(targetId, req.headers["accept-encoding"] != undefined && req.headers["accept-encoding"].includes("gzip"), req.headers["accept-encoding"] != undefined ? req.headers["accept-encoding"] : "", (result) => {
                                            if (typeof (result[0]) == "string" && result[0].startsWith("{\"errors\":")) { res.removeHeader("Content-disposition"); res.setHeader("content-type", "application/json; charset=utf-8"); res.statusCode = 400; }
                                            if (result[1] == true) {
                                                res.setHeader("Content-Encoding", result[2])
                                            }
                                            res.send(result[0])
                                        })
                                        return
                                    }
                                    else {
                                        if (buffer.toString("utf8").startsWith("{\"errors\":")) { res.removeHeader("Content-disposition"); res.setHeader("content-type", "application/json; charset=utf-8"); res.statusCode = 400; }
                                        res.status(res1.statusCode).send(buffer)
                                        return
                                    }
                                }
                                else {
                                    if (buffer.toString("utf8").startsWith("{\"errors\":")) { res.removeHeader("Content-disposition"); res.setHeader("content-type", "application/json; charset=utf-8"); res.statusCode = 400; }
                                    res.status(res1.statusCode).send(buffer)
                                    return
                                }
                            })
                        })

                    } catch {
                        res.status(500).end()
                        return
                    }
                }
                else {
                    getAsset(targetId, req.headers["accept-encoding"] != undefined && req.headers["accept-encoding"].includes("gzip"), req.headers["accept-encoding"] != undefined ? req.headers["accept-encoding"] : "", (result) => {
                        if (typeof (result[0]) == "string" && result[0].startsWith("{\"errors\":")) { res.removeHeader("Content-disposition"); res.setHeader("content-type", "application/json; charset=utf-8"); res.statusCode = 400; }
                        if (result[1] == true) {
                            res.setHeader("content-encoding", result[2])
                        }
                        res.send(result[0])
                    })
                }
            }
        }
    }
    else {
        res.status(404).end()
    }
})

app.get("/v1/asset", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    var assetfound = false
    var assetfound1 = false
    var targetId = req.query.id || req.query.assetversionid
    if (isNumeric(targetId)) {
        var duplicatecount = 0
        filesystem.readdirSync("./uploads").forEach(file => {
            var splitted = file.split('.')
            if (splitted[0] == targetId.toString().trim()) {
                if (verbose) {
                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from uploads folder (Asset)")
                }

                res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                if (file.endsWith(".lua")) {
                    res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from((useNewSignatureAssetFormat ? "\r\n--rbxassetid%" + targetId + "%\r\n" : "%" + targetId + "%\r\n"), "utf8") + filesystem.readFileSync("./uploads/" + file), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + (useNewSignatureAssetFormat ? "%\r\n--rbxassetid%" + targetId + "%\r\n" : "%\r\n%" + targetId + "%\r\n") + filesystem.readFileSync("./uploads/" + file, "utf8"))
                }
                else {
                    if (file.endsWith(".rbxl") || file.endsWith(".rbxlx")) {
                        if (req.ip.endsWith("127.0.0.1") || req.ip == "::1") {
                            res.status(200).send(filesystem.readFileSync("./uploads/" + file))
                        }
                        else {
                            res.status(403).send("{\"errors\": [{\"code\":409, \"message\":\"User is not authorized to access Asset.\"}], \"isArchived\": false, \"assetTypeId\": 0, \"isRecordable\": false}")
                        }
                    }
                    else {
                        res.status(200).send(filesystem.readFileSync("./uploads/" + file))
                    }
                }
                assetfound1 = true
                return
            }
        })
        if (assetfound1 == false) {
            filesystem.readdirSync(assetfolder).forEach(file => {
                var splitted = file.split('.')
                if (splitted[0] == targetId.toString().trim()) {
                    if (verbose) {
                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from asset folder (Asset)")
                    }

                    if (calculateDuplicateFiles(splitted[0], assetfolder) > 1) {
                        if (duplicatecount == 0 && (splitted[1] == "png" || splitted[1] == "jpg" || splitted[1] == "jpeg" || splitted[1] == "bmp")) {
                            duplicatecount++
                            //do nothing for christ sake
                        }
                        else {
                            res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                            if (file.endsWith(".lua")) {
                                res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from((useNewSignatureAssetFormat ? "\r\n--rbxassetid%" + targetId + "%\r\n" : "%" + targetId + "%\r\n"), "utf8") + filesystem.readFileSync(assetfolder + "/" + file), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + (useNewSignatureAssetFormat ? "%\r\n--rbxassetid%" + targetId + "%\r\n" : "%\r\n%" + targetId + "%\r\n") + filesystem.readFileSync(assetfolder + "/" + file, "utf8"))
                            }
                            else {
                                if (file.endsWith(".rbxl") || file.endsWith(".rbxlx")) {
                                    if (req.ip.endsWith("127.0.0.1") || req.ip == "::1") {
                                        res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                                    }
                                    else {
                                        res.status(403).send("{\"errors\": [{\"code\":409, \"message\":\"User is not authorized to access Asset.\"}], \"isArchived\": false, \"assetTypeId\": 0, \"isRecordable\": false}")
                                    }
                                }
                                else {
                                    res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                                }
                            }
                            assetfound = true
                            return
                        }
                    }
                    else {
                        res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                        if (file.endsWith(".lua")) {
                            res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from((useNewSignatureAssetFormat ? "\r\n--rbxassetid%" + targetId + "%\r\n" : "%" + targetId + "%\r\n"), "utf8") + filesystem.readFileSync(assetfolder + "/" + file), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + (useNewSignatureAssetFormat ? "%\r\n--rbxassetid%" + targetId + "%\r\n" : "%\r\n%" + targetId + "%\r\n") + filesystem.readFileSync(assetfolder + "/" + file, "utf8"))
                        }
                        else {
                            if (file.endsWith(".rbxl") || file.endsWith(".rbxlx")) {
                                if (req.ip.endsWith("127.0.0.1") || req.ip == "::1") {
                                    res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                                }
                                else {
                                    res.status(403).send("{\"errors\": [{\"code\":409, \"message\":\"User is not authorized to access Asset.\"}], \"isArchived\": false, \"assetTypeId\": 0, \"isRecordable\": false}")
                                }
                            }
                            else {
                                res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                            }
                        }
                        assetfound = true
                        return
                    }

                }
            })
            assetPackList.forEach((pathAsset) => {
                if (assetfound == false) {
                    filesystem.readdirSync(pathAsset).forEach(file => {
                        var splitted = file.split('.')
                        if (splitted[0] == targetId.toString().trim()) {
                            if (verbose) {
                                console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from an asset pack (Asset)")
                            }

                            if (calculateDuplicateFiles(splitted[0], pathAsset) > 1) {
                                if (duplicatecount == 0 && (splitted[1] == "png" || splitted[1] == "jpg" || splitted[1] == "jpeg" || splitted[1] == "bmp")) {
                                    duplicatecount++
                                    //do nothing for christ sake
                                }
                                else {
                                    res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                                    if (file.endsWith(".lua")) {
                                        res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from((useNewSignatureAssetFormat ? "\r\n--rbxassetid%" + targetId + "%\r\n" : "%" + targetId + "%\r\n"), "utf8") + filesystem.readFileSync(pathAsset + "/" + file), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + (useNewSignatureAssetFormat ? "%\r\n--rbxassetid%" + targetId + "%\r\n" : "%\r\n%" + targetId + "%\r\n") + filesystem.readFileSync(pathAsset + "/" + file, "utf8"))
                                    }
                                    else {
                                        if (file.endsWith(".rbxl") || file.endsWith(".rbxlx")) {
                                            if (req.ip.endsWith("127.0.0.1") || req.ip == "::1") {
                                                res.status(200).send(filesystem.readFileSync(pathAsset + "/" + file))
                                            }
                                            else {
                                                res.status(403).send("{\"errors\": [{\"code\":409, \"message\":\"User is not authorized to access Asset.\"}], \"isArchived\": false, \"assetTypeId\": 0, \"isRecordable\": false}")
                                            }
                                        }
                                        else {
                                            res.status(200).send(filesystem.readFileSync(pathAsset + "/" + file))
                                        }
                                    }
                                    assetfound = true
                                    return
                                }
                            }
                            else {
                                res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                                if (file.endsWith(".lua")) {
                                    res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from((useNewSignatureAssetFormat ? "\r\n--rbxassetid%" + targetId + "%\r\n" : "%" + targetId + "%\r\n"), "utf8") + filesystem.readFileSync(pathAsset + "/" + file), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + (useNewSignatureAssetFormat ? "%\r\n--rbxassetid%" + targetId + "%\r\n" : "%\r\n%" + targetId + "%\r\n") + filesystem.readFileSync(pathAsset + "/" + file, "utf8"))
                                }
                                else {
                                    if (file.endsWith(".rbxl") || file.endsWith(".rbxlx")) {
                                        if (req.ip.endsWith("127.0.0.1") || req.ip == "::1") {
                                            res.status(200).send(filesystem.readFileSync(pathAsset + "/" + file))
                                        }
                                        else {
                                            res.status(403).send("{\"errors\": [{\"code\":409, \"message\":\"User is not authorized to access Asset.\"}], \"isArchived\": false, \"assetTypeId\": 0, \"isRecordable\": false}")
                                        }
                                    }
                                    else {
                                        res.status(200).send(filesystem.readFileSync(pathAsset + "/" + file))
                                    }
                                }
                                assetfound = true
                                return
                            }
                        }
                    })
                }
            })
            if (assetfound == false) {
                res.setHeader("Content-disposition", "attachment; filename=\"" + targetId + "\"")
                if (assetsFromServer && joining) {
                    try {
                        var options = {
                            host: ip,
                            port: 80,
                            path: "/asset?id=" + targetId,
                            method: "GET",
                            headers: req.headers
                        }

                        http.get(options, (res1) => {
                            var data = [], output
                            if (res1.headers["content-encoding"] == 'gzip') {
                                if (verbose) {
                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from local server (Asset) [gzip compression]")
                                }
                                var gzip = zlib.createGunzip()
                                res1.pipe(gzip)
                                output = gzip
                            }
                            else if (res1.headers["content-encoding"] == 'deflate') {
                                if (verbose) {
                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from local server (Asset) [deflate compression]")
                                }
                                var deflate = zlib.createDeflate()
                                res1.pipe(deflate)
                                output = deflate
                            }
                            else {
                                if (verbose) {
                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + targetId + " from local server (Asset)")
                                }
                                output = res1
                            }
                            output.on("data", (chunk) => {
                                data.push(chunk)
                            })
                            output.on("end", () => {
                                var buffer = Buffer.concat(data)
                                if (buffer.length < 60) {
                                    if (buffer.toString().startsWith("{\"errors\"")) {
                                        getAsset(targetId, req.headers["accept-encoding"] != undefined && req.headers["accept-encoding"].includes("gzip"), req.headers["accept-encoding"] != undefined ? req.headers["accept-encoding"] : "", (result) => {
                                            if (typeof (result[0]) == "string" && result[0].startsWith("{\"errors\":")) { res.removeHeader("Content-disposition"); res.setHeader("content-type", "application/json; charset=utf-8"); res.statusCode = 400; }
                                            if (result[1] == true) {
                                                res.setHeader("content-encoding", result[2])
                                            }
                                            res.send(result[0])
                                        })
                                        return
                                    }
                                    else {
                                        if (buffer.toString("utf8").startsWith("{\"errors\":")) { res.removeHeader("Content-disposition"); res.setHeader("content-type", "application/json; charset=utf-8"); res.statusCode = 400; }
                                        res.status(res1.statusCode).send(buffer)
                                        return
                                    }
                                }
                                else {
                                    if (buffer.toString("utf8").startsWith("{\"errors\":")) { res.removeHeader("Content-disposition"); res.setHeader("content-type", "application/json; charset=utf-8"); res.statusCode = 400; }
                                    res.status(res1.statusCode).send(buffer)
                                    return
                                }
                            })
                        })

                    } catch {
                        res.status(500).end()
                        return
                    }
                }
                else {
                    getAsset(targetId, req.headers["accept-encoding"] != undefined && req.headers["accept-encoding"].includes("gzip"), req.headers["accept-encoding"] != undefined ? req.headers["accept-encoding"] : "", (result) => {
                        if (typeof (result[0]) == "string" && result[0].startsWith("{\"errors\":")) { res.removeHeader("Content-disposition"); res.setHeader("content-type", "application/json; charset=utf-8"); res.statusCode = 400; }
                        if (result[1] == true) {
                            res.setHeader("content-encoding", result[2])
                        }
                        res.send(result[0])
                    })
                }
            }
        }
    }
    else {
        res.status(404).end()
    }
})

function translateAssetTypeToAssetTypeId(assetType) {
    switch (assetType) {
        case "Image": return 1;
        case "TShirt": return 2;
        case "Mesh": return 3;
        case "Lua": return 5;
        case "Hat": return 8;
        case "Place": return 9;
        case "Decal": return 13;
        case "Animation": return 24;
        case "Shirt": return 11;
        case "Pants": return 12;
        case "Model": return 10;
        case "Video": return 62;
        case "Audio": return 3;
        case "Face": return 18;
        case "Head": return 17;
        case "MeshPart": return 40;
        case "Badge": return 21;
        case "GamePass": return 34;
        case "Package": return 32;
        case "EmoteAnimation": return 61;
        case "Plugin": return 38;
        case "HairAccessory": return 41;
        case "FaceAccessory": return 42;
        case "NeckAccessory": return 43;
        case "ShoulderAccesory": return 44;
        case "FrontAccessory": return 45;
        case "BackAccessory": return 46;
        case "WaistAccessory": return 47;
        default: return 10;
    }
}

function translateAssetTypeIdToAssetType(assetTypeId) {
    switch (assetTypeId) {
        case 1: return "Image";
        case 2: return "TShirt";
        case 3: return "Mesh";
        case 5: return "Lua";
        case 8: return "Hat";
        case 9: return "Place";
        case 13: return "Decal";
        case 24: return "Animation";
        case 11: return "Shirt";
        case 12: return "Pants";
        case 10: return "Model";
        case 62: return "Video";
        case 3: return "Audio";
        case 18: return "Face";
        case 17: return "Head";
        case 40: return "MeshPart";
        case 21: return "Badge";
        case 34: return "GamePass";
        case 32: return "Package";
        case 61: return "EmoteAnimation";
        case 38: return "Plugin";
        case 41: return "HairAccessory";
        case 42: return "FaceAccessory";
        case 43: return "NeckAccessory";
        case 44: return "ShoulderAccesory";
        case 45: return "FrontAccessory";
        case 46: return "BackAccessory";
        case 47: return "WaistAccessory";
        default: return "Model";
    }
}

async function createBatchResponse(request) {
    var edit = ""
    if (filesystem.existsSync("./assettype.json")) assetTypeJSON = JSON.parse(filesystem.readFileSync("./assettype.json", "utf8"))
    if (Array.isArray(request)) {
        request.forEach((requestAsset) => {
            if (filesystem.existsSync("./assettype.json") || requestAsset["assetType"] != undefined) {
                if (requestAsset["assetType"] != undefined) {
                    if (requestAsset != request[request.length - 1]) {
                        edit = edit + "{\"location\": \"" + ((requestAsset["assetType"] == "Image") ? "http://reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + requestAsset["assetId"] + "&wd=700&ht=700&fmt=png" : "http://assetdelivery.reblox.zip/v1/asset/?id=" + requestAsset["assetId"]) + "\", \"requestId\": \"" + requestAsset["requestId"] + "\", \"isArchived\":false, \"assetTypeId\": " + translateAssetTypeToAssetTypeId(requestAsset["assetType"]).toString() + ", \"isRecordable\": true }, "
                    }
                    else {
                        edit += "{\"location\": \"" + ((requestAsset["assetType"] == "Image") ? "http://reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + requestAsset["assetId"] + "&wd=700&ht=700&fmt=png" : "http://assetdelivery.reblox.zip/v1/asset/?id=" + requestAsset["assetId"]) + "\", \"requestId\": \"" + requestAsset["requestId"] + "\", \"isArchived\":false, \"assetTypeId\": " + translateAssetTypeToAssetTypeId(requestAsset["assetType"]).toString() + ", \"isRecordable\": true }"
                    }
                }
                else {
                    if (requestAsset != request[request.length - 1]) {
                        edit += "{\"location\": \"" + ((getAssetType(requestAsset["assetId"]) == 1) ? "http://reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + requestAsset["assetId"] + "&wd=700&ht=700&fmt=png" : "http://assetdelivery.reblox.zip/v1/asset/?id=" + requestAsset["assetId"]) + "\", \"requestId\": \"" + requestAsset["requestId"] + "\", \"isArchived\":false, \"assetTypeId\": " + getAssetType(requestAsset["assetId"]).toString() + ", \"isRecordable\": true }, "
                    }
                    else {
                        edit += "{\"location\": \"" + ((getAssetType(requestAsset["assetId"]) == 1) ? "http://reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + requestAsset["assetId"] + "&wd=700&ht=700&fmt=png" : "http://assetdelivery.reblox.zip/v1/asset/?id=" + requestAsset["assetId"]) + "\", \"requestId\": \"" + requestAsset["requestId"] + "\", \"isArchived\":false, \"assetTypeId\": " + getAssetType(requestAsset["assetId"]).toString() + ", \"isRecordable\": true }"
                    }
                }
            }
            else {
                if (requestAsset != request[request.length - 1]) {
                    edit += "{\"location\": \"" + ((getAssetType(requestAsset["assetId"]) == 1) ? "http://reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + requestAsset["assetId"] + "&wd=700&ht=700&fmt=png" : "http://assetdelivery.reblox.zip/v1/asset/?id=" + requestAsset["assetId"]) + "\", \"requestId\": \"" + requestAsset["requestId"] + "\", \"isArchived\":false, \"assetTypeId\": " + getAssetType(requestAsset["assetId"]).toString() + ", \"isRecordable\": true }, "
                }
                else {
                    edit += "{\"location\": \"" + ((getAssetType(requestAsset["assetId"]) == 1) ? "http://reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + requestAsset["assetId"] + "&wd=700&ht=700&fmt=png" : "http://assetdelivery.reblox.zip/v1/asset/?id=" + requestAsset["assetId"]) + "\", \"requestId\": \"" + requestAsset["requestId"] + "\", \"isArchived\":false, \"assetTypeId\": " + getAssetType(requestAsset["assetId"]).toString() + ", \"isRecordable\": true }"
                }
            }
        })
        return "[" + edit + "]"
    }
    else {
        return "{\"errors\": [{\"code\": 400, \"message\": \"Request was not in correct format\"}]}"
    }
}

app.post("/v1/assets/batch", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")

    createBatchResponse(req.body).then((result) => {
        if (result.startsWith("{\"errors\": [{")) {
            res.status(JSON.parse(result)["errors"][0]["code"]).send(result)
        }
        else {
            res.status(200).send(result)
        }
    })
})

app.get("/Thumbs/Avatar.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("Content-disposition", "attachment; filename=\"avatar.png\"")
    if (joining) {
        var options = {
            host: ip,
            port: 80,
            path: req.originalUrl,
            method: "GET"
        }
        http.get(options, (res1) => {
            var data = []

            res1.on("data", (chunk) => {
                data.push(chunk)
            })

            res1.on("end", () => {
                var buffer = Buffer.concat(data)

                res.status(res1.statusCode).send(buffer)
            })
        })
    }
    else {
        if (req.query.userId != undefined && isNumeric(req.query.userId)) {
            if (filesystem.existsSync("./clothes/" + req.query.userId + ".json")) {
                var json = JSON.parse(filesystem.readFileSync("./clothes/" + req.query.userId + ".json"))
                if (json["base64FullBody"] != undefined && json["base64FullBody"] != "") {
                    res.status(200).send(Buffer.from(json["base64FullBody"], "base64"))
                }
                else {
                    res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
                }
            }
            else {
                res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
            }
        }
        else if (req.query.username != undefined) {
            var path2 = path.resolve(req.query.username)
            var found = false
            if (path2.startsWith(__dirname)) {
                memoryUsers.forEach((user) => {
                    if (user["username"] == req.query.username) {
                        if (user["userId"] != undefined) {
                            found = true
                            if (filesystem.existsSync("./clothes/" + user["userId"] + ".json")) {
                                var json = JSON.parse(filesystem.readFileSync("./clothes/" + user["userId"] + ".json"))
                                if (json["base64FullBody"] != undefined && json["base64FullBody"] != "") {
                                    res.status(200).send(Buffer.from(json["base64FullBody"], "base64"))
                                }
                                else {
                                    res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
                                }
                            }
                            else {
                                res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
                            }
                            return
                        }
                    }
                })

                if (found == false) {
                    res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
                }
            }
            else {
                res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
            }
        }
        else {
            res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
        }
    }
})

app.get("/avatar-thumbnail/image", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("Content-disposition", "attachment; filename=\"avatar.png\"")
    if (joining) {
        var options = {
            host: ip,
            port: 80,
            path: req.originalUrl,
            method: "GET"
        }
        http.get(options, (res1) => {
            var data = []

            res1.on("data", (chunk) => {
                data.push(chunk)
            })

            res1.on("end", () => {
                var buffer = Buffer.concat(data)

                res.status(res1.statusCode).send(buffer)
            })
        })
    }
    else {
        if (req.query.userId != undefined && isNumeric(req.query.userId)) {
            if (filesystem.existsSync("./clothes/" + req.query.userId + ".json")) {
                var json = JSON.parse(filesystem.readFileSync("./clothes/" + req.query.userId + ".json"))
                if (json["base64FullBody"] != undefined && json["base64FullBody"] != "") {
                    res.status(200).send(Buffer.from(json["base64FullBody"], "base64"))
                }
                else {
                    res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
                }
            }
            else {
                res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
            }
        }
        else if (req.query.username != undefined) {
            var path2 = path.resolve(req.query.username)
            var found = false
            if (path2.startsWith(__dirname)) {
                memoryUsers.forEach((user) => {
                    if (user["username"] == req.query.username) {
                        if (user["userId"] != undefined) {
                            found = true
                            if (filesystem.existsSync("./clothes/" + user["userId"] + ".json")) {
                                var json = JSON.parse(filesystem.readFileSync("./clothes/" + user["userId"] + ".json"))
                                if (json["base64FullBody"] != undefined && json["base64FullBody"] != "") {
                                    res.status(200).send(Buffer.from(json["base64FullBody"], "base64"))
                                }
                                else {
                                    res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
                                }
                            }
                            else {
                                res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
                            }
                            return
                        }
                    }
                })

                if (found == false) {
                    res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
                }
            }
            else {
                res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
            }
        }
        else {
            res.status(200).send(filesystem.readFileSync(assetfolder + "/avatar.png"))
        }
    }
})


app.get("/Thumbs/GameIcon.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    var assetfound = false
    var assetfound1 = false
    if (isNumeric(req.query.assetId)) {
        if (verbose) {
            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + req.query.assetId + " from Roblox server/file (Image)")
        }
        filesystem.readdirSync("./icons").forEach(file => {
            var splitted = file.split('.')
            if (splitted[0] == req.query.assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                res.status(200).send(filesystem.readFileSync("./icons/" + file))
                assetfound1 = true
                return
            }
        })

        if (assetfound1 == false) {
            filesystem.readdirSync(assetfolder).forEach(file => {
                var splitted = file.split('.')
                if (splitted[0] == req.query.assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                    res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                    res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                    assetfound = true
                    return
                }
            })
            assetPackList.forEach((pathAsset) => {
                if (assetfound == false) {
                    filesystem.readdirSync(pathAsset).forEach(file => {
                        var splitted = file.split('.')
                        if (splitted[0] == req.query.assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                            res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                            res.status(200).send(filesystem.readFileSync(pathAsset + "/" + file))
                            assetfound = true
                            return
                        }
                    })
                }
            })
            if (assetfound == false) {
                var assetId = req.query.assetId
                if (filesystem.existsSync("./gametemplates.json")) {
                    var jsondata = JSON.parse("{\"data\": [" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]}")

                    if (jsondata["data"].length > 0) {
                        jsondata["data"].forEach((template) => {
                            if (template["universe"]["rootPlaceId"] == assetId) {
                                assetId = template["universe"]["id"]
                                return
                            }
                        })
                    }
                }
                var options1 = {
                    host: (proxyUrl != "" ? 'thumbnails.' + proxyUrl : 'thumbnails.roblox.com'),
                    port: 443,
                    path: '/v1/games/icons?universeIds=' + assetId + '&returnPolicy=PlaceHolder&size=' + req.query.width + 'x' + req.query.height + '&format=Png',
                    method: "GET"
                }
                var infoiresult = ""
                https.get(options1, (res2) => {

                    res2.setEncoding("utf8")
                    res2.on("data", (chunk) => {
                        infoiresult += chunk
                    })
                    res2.on("end", () => {
                        var jsoninfo1 = JSON.parse(infoiresult)
                        if (jsoninfo1["data"] != undefined && jsoninfo1["data"].length > 0) {
                            var options2 = {
                                host: 'tr.rbxcdn.com',
                                port: 443,
                                path: jsoninfo1["data"][0]["imageUrl"].toString().slice(21).length == 40 ? jsoninfo1["data"][0]["imageUrl"].toString().slice(21) + "/512/512/Image/Png/noFilter" : jsoninfo1["data"][0]["imageUrl"].toString().slice(21),
                                //weird...
                                method: "GET",
                                headers: {
                                    "User-Agent": "RobloxStudio/WinInet"
                                }

                            }
                            https.get(options2, (res3) => {
                                var data = [], output
                                if (res3.headers["content-encoding"] == 'gzip') {
                                    if (verbose) {
                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + req.query.assetId + " from Roblox server (Image) [gzip compression]")
                                    }
                                    var gzip = zlib.createGunzip()
                                    res3.pipe(gzip)
                                    output = gzip
                                }
                                else if (res3.headers["content-encoding"] == 'deflate') {
                                    if (verbose) {
                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + req.query.assetId + " from Roblox server (Image) [deflate compression]")
                                    }
                                    var deflate = zlib.createDeflate()
                                    res3.pipe(deflate)
                                    output = deflate
                                }
                                else {
                                    if (verbose) {
                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + req.query.assetId + " from Roblox server (Image)")
                                    }
                                    output = res3
                                }
                                output.on("data", (chunk) => {
                                    data.push(chunk)
                                })
                                output.on("end", () => {
                                    var buffer = Buffer.concat(data)
                                    res.setHeader("Content-disposition", "attachment; filename=\"" + req.query.assetId + ".png\"")
                                    res.status(200).send(buffer)
                                    assetfound = true
                                })
                            })
                        }
                        else {
                            res.status(200).send(filesystem.readFileSync(assetfolder + "/gameicon.png"))
                        }
                    })
                })
            }
            else {
                res.status(200).send(filesystem.readFileSync(assetfolder + "/gameicon.png"))
            }
        }
    }
})

app.get("/Thumbs/Asset.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    var assetfound = false
    var assetfound2 = false
    var assetfound1 = false
    var assetId = req.query.assetid || req.query.assetId || req.query.AssetID
    if (isNumeric(assetId) && (req.query.format == "png" || req.query.format == "jpeg" || req.query.format == "webp" || req.query.format == undefined)) {
        if (verbose) {
            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server/file (Image)")
        }
        filesystem.readdirSync("./icons").forEach(file => {
            var splitted = file.split('.')
            if (splitted[0] == assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                res.status(200).send(filesystem.readFileSync("./icons/" + file))
                assetfound2 = true
                return
            }
        })

        if (assetfound2 == false) {
            filesystem.readdirSync("./thumbs").forEach(file => {
                var splitted = file.split('.')
                if (splitted[0] == assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                    res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                    res.status(200).send(filesystem.readFileSync("./thumbs/" + file))
                    assetfound1 = true
                    return
                }
            })

            if (assetfound1 == false) {
                filesystem.readdirSync(assetfolder).forEach(file => {
                    var splitted = file.split('.')
                    if (splitted[0] == assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                        res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                        res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                        assetfound = true
                        return
                    }
                })
                assetPackList.forEach((pathAsset) => {
                    if (assetfound == false) {
                        filesystem.readdirSync(pathAsset).forEach(file => {
                            var splitted = file.split('.')
                            if (splitted[0] == assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                                res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                                res.status(200).send(filesystem.readFileSync(pathAsset + "/" + file))
                                assetfound = true
                                return
                            }
                        })
                    }
                })
                if (assetfound == false && isInternetAvailable) {
                    if (joining) {
                        var options = {
                            host: ip,
                            port: 80,
                            path: req.originalUrl,
                            method: "GET"
                        }

                        http.get(options, (res1) => {
                            var data = []

                            res1.on("data", (chunk) => {
                                data.push(chunk)
                            })

                            res1.on("end", () => {
                                var buffer = Buffer.concat(data)
                                if (res1.statusCode == 200) {
                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from local server (Image)")
                                    res.status(res1.statusCode).send(buffer)
                                }
                                else {
                                    var options1 = {
                                        host: (proxyUrl != "" ? 'thumbnails.' + proxyUrl : 'thumbnails.roblox.com'),
                                        port: 443,
                                        path: '/v1/assets?assetIds=' + assetId + '&returnPolicy=PlaceHolder&size=700x700&format=' + (req.query.format != undefined ? req.query.format : "png"),
                                        method: "GET"
                                    }
                                    var infoiresult = ""
                                    https.get(options1, (res2) => {
                                        res2.setEncoding("utf8")
                                        res2.on("data", (chunk) => {
                                            infoiresult += chunk
                                        })
                                        res2.on("end", () => {
                                            if (infoiresult.trim().startsWith("{") || infoiresult.trim().startsWith("[")) {
                                                var jsoninfo1 = JSON.parse(infoiresult)
                                                if (jsoninfo1["data"] != undefined) {
                                                    var options2 = {
                                                        host: 'tr.rbxcdn.com',
                                                        port: 443,
                                                        path: jsoninfo1["data"][0]["imageUrl"].toString().slice(21),
                                                        method: "GET",
                                                        headers: {
                                                            "User-Agent": "RobloxStudio/WinInet"
                                                        }
                                                    }
                                                    https.get(options2, (res3) => {
                                                        var data = [], output
                                                        if (res3.headers["content-encoding"] == 'gzip') {
                                                            if (verbose) {
                                                                console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from local server (Image) [gzip compression]")
                                                            }
                                                            var gzip = zlib.createGunzip()
                                                            res3.pipe(gzip)
                                                            output = gzip
                                                        }
                                                        else if (res3.headers["content-encoding"] == 'deflate') {
                                                            if (verbose) {
                                                                console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from local server (Image) [deflate compression]")
                                                            }
                                                            var deflate = zlib.createDeflate()
                                                            res3.pipe(deflate)
                                                            output = deflate
                                                        }
                                                        else {
                                                            if (verbose) {
                                                                console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from local server (Image)")
                                                            }
                                                            output = res3
                                                        }
                                                        output.on("data", (chunk) => {
                                                            data.push(chunk)
                                                        })
                                                        output.on("end", () => {
                                                            var buffer = Buffer.concat(data)
                                                            res.setHeader("Content-disposition", "attachment; filename=\"" + assetId + "." + (req.query.format != undefined ? req.query.format : "png") + "\"")
                                                            res.status(200).send(buffer)
                                                            if (saveFile) {
                                                                if (filesystem.existsSync("./saved") == false) filesystem.mkdirSync("./saved");
                                                                filesystem.writeFileSync("./saved/" + assetId + "." + (req.query.format != undefined ? req.query.format : "png"), buffer)
                                                            }
                                                            assetfound = true
                                                        })
                                                    })
                                                } else {
                                                    console.log("\x1b[31m%s\x1b[0m", "<ERROR> Something went wrong when trying to download image " + assetId + " from the Roblox server!")
                                                    res.status(400).send("{\"errors\":[{\"code\": 0, \"message\":\"BadRequest\"}]}")
                                                }
                                            }
                                            else {
                                                res.status(200).send(infoiresult)
                                            }
                                        })
                                    })
                                }
                            })
                        }).on("error", () => {
                            res.status(500).end()
                        })
                    }
                    else {
                        var options1 = {
                            host: (proxyUrl != "" ? 'thumbnails.' + proxyUrl : 'thumbnails.roblox.com'),
                            port: 443,
                            path: '/v1/assets?assetIds=' + assetId + '&returnPolicy=PlaceHolder&size=700x700&format=' + (req.query.format != undefined ? req.query.format : "png"),
                            method: "GET"
                        }
                        var infoiresult = ""
                        https.get(options1, (res2) => {
                            res2.setEncoding("utf8")
                            res2.on("data", (chunk) => {
                                infoiresult += chunk
                            })
                            res2.on("end", () => {
                                if (infoiresult.trim().startsWith("{") || infoiresult.trim().startsWith("[")) {
                                    var jsoninfo1 = JSON.parse(infoiresult)
                                    if (jsoninfo1["data"] != undefined) {
                                        var options2 = {
                                            host: 'tr.rbxcdn.com',
                                            port: 443,
                                            path: jsoninfo1["data"][0]["imageUrl"].toString().slice(21),
                                            method: "GET",
                                            headers: {
                                                "User-Agent": "RobloxStudio/WinInet"
                                            }
                                        }
                                        https.get(options2, (res3) => {

                                            var data = [], output
                                            if (res3.headers["content-encoding"] == 'gzip') {
                                                if (verbose) {
                                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server (Image) [gzip compression]")
                                                }
                                                var gzip = zlib.createGunzip()
                                                res3.pipe(gzip)
                                                output = gzip
                                            }
                                            else if (res3.headers["content-encoding"] == 'deflate') {
                                                if (verbose) {
                                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server (Image) [deflate compression]")
                                                }
                                                var deflate = zlib.createDeflate()
                                                res3.pipe(deflate)
                                                output = deflate
                                            }
                                            else {
                                                if (verbose) {
                                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server (Image)")
                                                }
                                                output = res3
                                            }
                                            output.on("data", (chunk) => {
                                                data.push(chunk)
                                            })
                                            output.on("end", () => {
                                                var buffer = Buffer.concat(data)
                                                res.setHeader("Content-disposition", "attachment; filename=\"" + assetId + "." + (req.query.format != undefined ? req.query.format : "png") + "\"")
                                                res.status(200).send(buffer)
                                                if (saveFile) {
                                                    if (filesystem.existsSync("./saved") == false) filesystem.mkdirSync("./saved");
                                                    filesystem.writeFileSync("./saved/" + assetId + "." + (req.query.format != undefined ? req.query.format : "png"), buffer)
                                                }
                                                assetfound = true
                                            })
                                        })
                                    } else {
                                        console.log("\x1b[31m%s\x1b[0m", "<ERROR> Something went wrong when trying to download image " + assetId + " from the Roblox server!")
                                        res.status(400).send("{\"errors\":[{\"code\": 0, \"message\":\"BadRequest\"}]}")
                                    }
                                }
                                else {
                                    res.status(200).send(infoiresult)
                                }
                            })
                        })
                    }
                }
                else {
                    res.status(404).end()
                }
            }
        }
    }
    else {
        res.status(400).end()
    }
})

app.get("/Game/Tools/ThumbnailAsset.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")

    if (joining) {
        var options = {
            host: ip,
            port: 80,
            path: "/Game/Tools/ThumbnailAsset.ashx?aid=" + (req.query.aid != undefined ? req.query.aid : req.query.assetversionid) + "&wd=" + (req.query.wd != undefined ? req.query.wd : 700) + "&ht=" + (req.query.ht != undefined ? req.query.ht : 700) + "&fmt=" + (req.query.fmt != undefined ? req.query.fmt : "png"),
            method: "GET"
        }

        http.get(options, (res1) => {
            var data = []

            res1.on("data", (chunk) => {
                data.push(chunk)
            })

            res1.on("end", () => {
                var buffer = Buffer.concat(data)
                if (res1.statusCode == 200) {
                    res.status(res1.statusCode).send(buffer)
                }
                else {
                    var assetId = req.query.assetversionid || req.query.aid
                    var assetfound = false
                    var assetfound1 = false
                    var assetfound2 = false
                    if (isNumeric(assetId)) {
                        if (verbose) {
                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server/file (Image)")
                        }
                        filesystem.readdirSync("./icons").forEach(file => {
                            var splitted = file.split('.')
                            if (splitted[0] == assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                                res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                                res.status(200).send(filesystem.readFileSync("./icons/" + file))
                                assetfound2 = true
                                return
                            }
                        })
                        if (assetfound2 == false) {
                            filesystem.readdirSync("./thumbs").forEach(file => {
                                var splitted = file.split('.')
                                if (splitted[0] == assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                                    res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                                    res.status(200).send(filesystem.readFileSync("./uploads/" + file))
                                    assetfound1 = true
                                    return
                                }
                            })
                            if (assetfound1 == false) {
                                filesystem.readdirSync(assetfolder).forEach(file => {
                                    var splitted = file.split('.')
                                    if (splitted[0] == assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                                        res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                                        res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                                        assetfound = true
                                        return
                                    }
                                })
                                if (assetfound == false && isInternetAvailable) {
                                    var options1 = {
                                        host: (proxyUrl != "" ? 'thumbnails.' + proxyUrl : 'thumbnails.roblox.com'),
                                        port: 443,
                                        path: '/v1/assets?assetIds=' + assetId + '&returnPolicy=PlaceHolder&size=' + req.query.wd + 'x' + req.query.ht + '&format=' + req.query.fmt,
                                        method: "GET"
                                    }
                                    var infoiresult = ""

                                    https.get(options1, (res2) => {

                                        res2.setEncoding("utf8")
                                        res2.on("data", (chunk) => {
                                            infoiresult += chunk
                                        })
                                        res2.on("end", () => {
                                            var jsoninfo1 = JSON.parse(infoiresult)
                                            if (jsoninfo1["data"] == undefined) {
                                                console.log("\x1b[31m%s\x1b[0m", "<ERROR> Something went wrong when trying to download image " + assetId + " from the Roblox server!")
                                                res.status(400).send("{\"errors\":[{\"code\": 0, \"message\":\"BadRequest\"}]}")
                                            }
                                            else {
                                                var options2 = {
                                                    host: 'tr.rbxcdn.com',
                                                    port: 443,
                                                    path: jsoninfo1["data"][0]["imageUrl"].toString().slice(21),
                                                    method: "GET",
                                                    headers: {
                                                        "User-Agent": "RobloxStudio/WinInet"
                                                    }

                                                }
                                                https.get(options2, (res3) => {

                                                    var data = [], output
                                                    if (res3.headers["content-encoding"] == 'gzip') {
                                                        if (verbose) {
                                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server (Image) [gzip compression]")
                                                        }
                                                        var gzip = zlib.createGunzip()
                                                        res3.pipe(gzip)
                                                        output = gzip
                                                    }
                                                    else if (res3.headers["content-encoding"] == 'deflate') {
                                                        if (verbose) {
                                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server (Image) [deflate compression]")
                                                        }
                                                        var deflate = zlib.createDeflate()
                                                        res3.pipe(deflate)
                                                        output = deflate
                                                    }
                                                    else {
                                                        if (verbose) {
                                                            console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server (Image)")
                                                        }
                                                        output = res3
                                                    }
                                                    output.on("data", (chunk) => {
                                                        data.push(chunk)
                                                    })
                                                    output.on("end", () => {
                                                        var buffer = Buffer.concat(data)
                                                        res.setHeader("Content-disposition", "attachment; filename=\"" + assetId + "." + req.query.fmt + "\"")
                                                        res.status(200).send(buffer)
                                                        assetfound = true
                                                    })
                                                })
                                            }
                                        })
                                    })
                                }
                                else {
                                    res.status(404).end()
                                }
                            }

                        }
                    }
                    else {
                        res.status(400).json({ errors: [{ code: 400, message: "Request format is not valid" }] })
                    }
                }
            })
        })
    }
    else {
        var assetId = req.query.assetversionid || req.query.aid
        var assetfound = false
        var assetfound1 = false
        var assetfound2 = false
        if (isNumeric(assetId)) {
            if (verbose) {
                console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server/file (Image)")
            }
            filesystem.readdirSync("./icons").forEach(file => {
                var splitted = file.split('.')
                if (splitted[0] == assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                    res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                    res.status(200).send(filesystem.readFileSync("./icons/" + file))
                    assetfound2 = true
                    return
                }
            })
            if (assetfound2 == false) {
                filesystem.readdirSync("./thumbs").forEach(file => {
                    var splitted = file.split('.')
                    if (splitted[0] == assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                        res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                        res.status(200).send(filesystem.readFileSync("./thumbs/" + file))
                        assetfound1 = true
                        return
                    }
                })
                if (assetfound1 == false) {
                    filesystem.readdirSync(assetfolder).forEach(file => {
                        var splitted = file.split('.')
                        if (splitted[0] == assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                            res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                            res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                            assetfound = true
                            return
                        }
                    })
                    if (assetfound == false && isInternetAvailable) {
                        var options1 = {
                            host: (proxyUrl != "" ? 'thumbnails.' + proxyUrl : 'thumbnails.roblox.com'),
                            port: 443,
                            path: '/v1/assets?assetIds=' + assetId + '&returnPolicy=PlaceHolder&size=' + req.query.wd + 'x' + req.query.ht + '&format=' + req.query.fmt,
                            method: "GET"
                        }
                        var infoiresult = ""

                        https.get(options1, (res2) => {

                            res2.setEncoding("utf8")
                            res2.on("data", (chunk) => {
                                infoiresult += chunk
                            })
                            res2.on("end", () => {
                                var jsoninfo1 = JSON.parse(infoiresult)
                                if (jsoninfo1["data"] == undefined) {
                                    console.log("\x1b[31m%s\x1b[0m", "<ERROR> Something went wrong when trying to download image " + assetId + " from the Roblox server!")
                                    res.status(400).send("{\"errors\":[{\"code\": 0, \"message\":\"BadRequest\"}]}")
                                }
                                else {
                                    var options2 = {
                                        host: 'tr.rbxcdn.com',
                                        port: 443,
                                        path: jsoninfo1["data"][0]["imageUrl"].toString().slice(21),
                                        method: "GET",
                                        headers: {
                                            "User-Agent": "RobloxStudio/WinInet"
                                        }

                                    }
                                    https.get(options2, (res3) => {

                                        var data = [], output
                                        if (res3.headers["content-encoding"] == 'gzip') {
                                            if (verbose) {
                                                console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server (Image) [gzip compression]")
                                            }
                                            var gzip = zlib.createGunzip()
                                            res3.pipe(gzip)
                                            output = gzip
                                        }
                                        else if (res3.headers["content-encoding"] == 'deflate') {
                                            if (verbose) {
                                                console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server (Image) [deflate compression]")
                                            }
                                            var deflate = zlib.createDeflate()
                                            res3.pipe(deflate)
                                            output = deflate
                                        }
                                        else {
                                            if (verbose) {
                                                console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + assetId + " from Roblox server (Image)")
                                            }
                                            output = res3
                                        }
                                        output.on("data", (chunk) => {
                                            data.push(chunk)
                                        })
                                        output.on("end", () => {
                                            var buffer = Buffer.concat(data)
                                            res.setHeader("Content-disposition", "attachment; filename=\"" + assetId + "." + req.query.fmt + "\"")
                                            res.status(200).send(buffer)
                                            assetfound = true
                                        })
                                    })
                                }
                            })
                        })
                    }
                    else {
                        res.status(404).end()
                    }
                }
            }
        }
        else {
            res.status(400).json({ errors: [{ code: 400, message: "Request format is not valid" }] })
        }
    }
})

app.get("/game/GetCurrentUser.ashx", (req, res) => {
    if (AllowGetCurrentUser && userId > 0) {
        if (verbose == true && debuglevel == 2) {
            console.log("\x1b[32m%s\x1b[0m", "<DEBUG> Sending userId to the response for /game/GetCurrentUser.ashx")
        }
        res.status(200).send("" + userId)
    }
    else {
        if (verbose == true && debuglevel == 2) {
            console.log("\x1b[32m%s\x1b[0m", "<DEBUG> Sending null to the response for /game/GetCurrentUser.ashx (due to GetCurrentUser being disabled or the userId <= 0)")
        }
        res.status(200).send("null")
    }
})

app.get("/my/settings/json", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"ChangeUsernameEnabled\":true,\"IsAdmin\":false,\"UserId\":" + userId + ",\"Name\":\"" + username + "\",\"DisplayName\": \"" + username + "\", \"UserAbove13\":" + accountOver13 + ", \"IsEmailOnFile\":true,\"IsEmailVerified\":true,\"UserEmail\":\"r*****@fakerebloxemail.com\",\"UserEmailMasked\":true,\"UserEmailVerified\":true,\"LocaleApiDomain\":\"http://locale.reblox.zip\",\"ApiProxyDomain\":\"http://api.reblox.zip\",\"AuthDomain\":\"http://auth.reblox.zip\", \"IsOBC\": false, \"IsTBC\": false, \"IsAnyBC\": false, \"IsPremium\":false,\"AccountAgeInDays\":365,\"ClientIpAddress\":\"127.0.0.1\",\"IsDisplayNamesEnabled\": true,\"PremiumFeatureId\": null,\"HasValidPasswordSet\": true, \"AgeBracket\": 0, \"IsUiBootstrapModalV2Enabled\": true, \"InApp\": false, \"HasFreeNameChange\": false, \"IsAgeDownEnabled\": true, \"Facebook\": null, \"Twitter\": null, \"YouTube\": null, \"Twitch\": null}")
})

app.post("/AbuseReport/InGameChatHandler.ashx", (_, res) => {
    res.status(200).end()
})

app.post("/game/join.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "text/plain; charset=utf-8")
    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<INFO> Mid-2017 or earlier (or Player) detected, using join.ashx")
    if (filesystem.existsSync("./game/join.ashx")) {
        if (rbxSigVersion > 1) {
            if (filesystem.existsSync(private256Key)) {
                res.status(200).send((useNewSignatureFormat ? "--rbxsig" + rbxSigVersion + "%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("./game/join.ashx")]), filesystem.readFileSync(private256Key, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("./game/join.ashx", "utf8"))
            }
            else {
                res.status(200).send(filesystem.readFileSync("./game/join.ashx"))
            }
        }
        else {
            if (filesystem.existsSync(privateKey)) {
                res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("./game/join.ashx")]), filesystem.readFileSync(privateKey, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("./game/join.ashx", "utf8"))
            }
            else {
                res.status(200).send(filesystem.readFileSync("./game/join.ashx"))
            }
        }
    }
    else {
        if (req.query.isTeleport == "true") {
            generateJoinScript(req.query.isTeleport != undefined ? req.query.isTeleport : "false").then(async (result) => {
                await delay(300)
                if (rbxSigVersion > 1) {
                    if (filesystem.existsSync(privateKey)) {
                        res.status(200).send((useNewSignatureFormat ? "--rbxsig" + rbxSigVersion + "%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("joinscript.txt")]), filesystem.readFileSync(private256Key, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("joinscript.txt", "utf8"))
                    }
                    else {
                        res.status(200).send(filesystem.readFileSync("joinscript.txt"))
                    }
                }
                else {
                    if (filesystem.existsSync(privateKey)) {
                        res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("joinscript.txt")]), filesystem.readFileSync(privateKey, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("joinscript.txt", "utf8"))
                    }
                    else {
                        res.status(200).send(filesystem.readFileSync("joinscript.txt"))
                    }
                }
            })
        }
        else {
            if (rbxSigVersion > 1) {
                if (filesystem.existsSync(privateKey)) {
                    res.status(200).send((useNewSignatureFormat ? "--rbxsig" + rbxSigVersion + "%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("joinscript.txt")]), filesystem.readFileSync(private256Key, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("joinscript.txt", "utf8"))
                }
                else {
                    res.status(200).send(filesystem.readFileSync("joinscript.txt"))
                }
            }
            else {
                if (filesystem.existsSync(privateKey)) {
                    res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("joinscript.txt")]), filesystem.readFileSync(privateKey, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("joinscript.txt", "utf8"))
                }
                else {
                    res.status(200).send(filesystem.readFileSync("joinscript.txt"))
                }
            }
        }
    }
})

app.post("/game/placelauncher.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<INFO> 2018 or later (Player) detected, using placelauncher.ashx")
    if (rbxSigVersion >= 2 && userId < 1) {
        res.status(400).send("{\"jobId\": \"Test\", \"status\":12, \"joinScriptUrl\":\"http://reblox.zip/game/join.ashx?isTeleport=" + (req.query.isTeleport != undefined ? req.query.isTeleport : "false") + "\",\"authenticationUrl\":\"http://reblox.zip/Login/Negotiate.ashx\", \"authenticationTicket\": \"SomeTicketThatDoesntCrash\", \"message\": \"Cannot join game with no authenticated user.\"}")
    }
    else {
        res.status(200).send("{\"jobId\": \"Test\", \"status\":2, \"joinScriptUrl\":\"http://reblox.zip/game/join.ashx?isTeleport=" + (req.query.isTeleport != undefined ? req.query.isTeleport : "false") + "\",\"authenticationUrl\":\"http://reblox.zip/Login/Negotiate.ashx\", \"authenticationTicket\": \"SomeTicketThatDoesntCrash\", \"message\": \"\"}")
    }
})

app.get("/game/placelauncher.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<INFO> 2015 or later (Player) detected, using placelauncher.ashx")
    if (rbxSigVersion >= 2 && userId < 1) {
        res.status(400).send("{\"jobId\": \"Test\", \"status\":12, \"joinScriptUrl\":\"http://reblox.zip/game/join.ashx?isTeleport=" + (req.query.isTeleport != undefined ? req.query.isTeleport : "false") + "\",\"authenticationUrl\":\"http://reblox.zip/Login/Negotiate.ashx\", \"authenticationTicket\": \"SomeTicketThatDoesntCrash\", \"message\": \"Cannot join game with no authenticated user.\"}")
    }
    else {
        res.status(200).send("{\"jobId\": \"Test\", \"status\":2, \"joinScriptUrl\":\"http://reblox.zip/game/join.ashx?isTeleport=" + (req.query.isTeleport != undefined ? req.query.isTeleport : "false") + "\",\"authenticationUrl\":\"http://reblox.zip/Login/Negotiate.ashx\", \"authenticationTicket\": \"SomeTicketThatDoesntCrash\", \"message\": \"\"}")
    }
})

app.get("/game/join.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "text/plain; charset=utf-8")
    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<INFO> Mid-2017 or earlier (or Player) detected, using join.ashx")
    if (filesystem.existsSync("./game/join.ashx")) {
        if (rbxSigVersion > 1) {
            if (filesystem.existsSync(private256Key)) {
                res.status(200).send((useNewSignatureFormat ? "--rbxsig" + rbxSigVersion + "%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("./game/join.ashx")]), filesystem.readFileSync(private256Key, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("./game/join.ashx", "utf8"))
            }
            else {
                res.status(200).send(filesystem.readFileSync("./game/join.ashx"))
            }
        }
        else {
            if (filesystem.existsSync(privateKey)) {
                res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("./game/join.ashx")]), filesystem.readFileSync(privateKey, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("./game/join.ashx", "utf8"))
            }
            else {
                res.status(200).send(filesystem.readFileSync("./game/join.ashx"))
            }
        }
    }
    else {
        if (req.query.isTeleport == "true") {
            generateJoinScript(req.query.isTeleport != undefined ? req.query.isTeleport : "false").then(async (result) => {
                await delay(300)
                if (rbxSigVersion > 1) {
                    if (filesystem.existsSync(privateKey)) {
                        res.status(200).send((useNewSignatureFormat ? "--rbxsig" + rbxSigVersion + "%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("joinscript.txt")]), filesystem.readFileSync(private256Key, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("joinscript.txt", "utf8"))
                    }
                    else {
                        res.status(200).send(filesystem.readFileSync("joinscript.txt"))
                    }
                }
                else {
                    if (filesystem.existsSync(privateKey)) {
                        res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("joinscript.txt")]), filesystem.readFileSync(privateKey, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("joinscript.txt", "utf8"))
                    }
                    else {
                        res.status(200).send(filesystem.readFileSync("joinscript.txt"))
                    }
                }
            })
        }
        else {
            if (rbxSigVersion > 1) {
                if (filesystem.existsSync(privateKey)) {
                    res.status(200).send((useNewSignatureFormat ? "--rbxsig" + rbxSigVersion + "%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("joinscript.txt")]), filesystem.readFileSync(private256Key, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("joinscript.txt", "utf8"))
                }
                else {
                    res.status(200).send(filesystem.readFileSync("joinscript.txt"))
                }
            }
            else {
                if (filesystem.existsSync(privateKey)) {
                    res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("joinscript.txt")]), filesystem.readFileSync(privateKey, "utf8")).toString("base64") + "%\r\n" + filesystem.readFileSync("joinscript.txt", "utf8"))
                }
                else {
                    res.status(200).send(filesystem.readFileSync("joinscript.txt"))
                }
            }
        }
    }
})

app.get("/Data/AutoSave.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<INFO> Mid-2012* or earlier detected, using autosave.ashx")
    if (filesystem.existsSync(privateKey)) {
        res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from([0x0D, 0x0A]) + filesystem.readFileSync("./game/autosave.ashx"), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + "%\r\n" + filesystem.readFileSync("./game/autosave.ashx", "utf8"))
    }
    else {
        res.status(200).send(filesystem.readFileSync("./game/autosave.ashx", "utf8"))
    }
})

app.get("/v1/places/:id/symbolic-links", (req, res) => {
    res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": []}")
})

app.post("/Data/Upload.ashx", trueRaw(500 * MB), async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (isNumeric(req.query.assetid)) {
        if (allowUploadFiles) {
            if (req.body != undefined) {
                if (req.headers["content-type"] == "*/*") {
                    var data = Buffer.from([0x00])
                    try {
                        if (req.headers["content-encoding"] == "gzip") {
                            data = zlib.gunzipSync(await req.body, { maxOutputLength: 500 * MB })
                        }
                        else if (req.headers["content-encoding"] == "inflate") {
                            data = zlib.deflateSync(await req.body, { maxOutputLength: 500 * MB })
                        }
                        else {
                            data = await req.body
                        }
                    }
                    catch {
                        res.status(413).end()
                    }

                    if (filesystem.existsSync("./uploads")) {
                        if (filesystem.existsSync("./uploads/" + req.query.assetid)) {
                            filesystem.unlinkSync("./uploads/" + req.query.assetid)
                            filesystem.writeFileSync("./uploads/" + req.query.assetid, data)
                        }
                        else {
                            filesystem.writeFileSync("./uploads/" + req.query.assetid, data)
                        }
                    }
                    else {
                        filesystem.mkdirSync("./uploads")
                        filesystem.writeFileSync("./uploads/" + req.query.assetid, data)
                    }
                }
                else {
                    if (filesystem.existsSync("./uploads")) {
                        if (filesystem.existsSync("./uploads/" + req.query.assetid)) {
                            filesystem.unlinkSync("./uploads/" + req.query.assetid)
                            filesystem.writeFileSync("./uploads/" + req.query.assetid, req.body)
                        }
                        else {
                            filesystem.writeFileSync("./uploads/" + req.query.assetid, req.body)
                        }
                    }
                    else {
                        filesystem.mkdirSync("./uploads")
                        filesystem.writeFileSync("./uploads/" + req.query.assetid, req.body)
                    }
                }
            }
            else {
                res.status(400).end()
                return
            }
        }
        else {
            if (verbose) console.log("\x1b[34m%s\x1b[0m", "<INFO> Blocked an upload from " + req.ip)
        }
        res.status(200).send(req.query.assetid + " 1")
    }
    else {
        res.status(400).end()
    }
})

app.post("/Analytics/Measurement.ashx", (_, res) => {
    res.status(200).end()
})

app.get("/Analytics/ContentProvider.ashx", (_, res) => {
    res.status(200).end()
})

app.get("/game/gameserver.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<INFO> Mid-2016* or earlier detected, using gameserver.ashx")
    if (filesystem.existsSync(privateKey)) {
        if (verbose == true && debuglevel == 2) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Signing the script as rbxsig and sending the script along with the rbxsig...")
        }
        res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), filesystem.readFileSync("./game/gameserver.ashx")]), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + "%\r\n" + filesystem.readFileSync("./game/gameserver.ashx", "utf8"))
    }
    else {
        if (verbose == true && debuglevel == 2) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Private key not detected, sending the script...")
        }
        res.status(200).send(filesystem.readFileSync("./game/gameserver.ashx", "utf8"))
    }
})

app.get("/game/visit.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<INFO> Mid-2016 or earlier detected, using visit.ashx")
    if (filesystem.existsSync(privateKey)) {
        if (verbose == true && debuglevel == 2) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Signing the script as rbxsig and sending the script along with the rbxsig...")
        }
        res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.concat([Buffer.from([0x0D, 0x0A]), Buffer.from(filesystem.readFileSync("./game/visit.ashx", "utf8").replace(new RegExp("%userId%", "g"), userId.toString()), "utf8")]), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + "%\r\n" + filesystem.readFileSync("./game/visit.ashx", "utf8").replace(new RegExp("%userId%", "g"), userId.toString()))
    }
    else {
        if (verbose == true && debuglevel == 2) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Private key not detected, sending the script...")
        }
        res.status(200).send(filesystem.readFileSync("./game/visit.ashx", "utf8").replace(new RegExp("%userId%", "g"), userId.toString()))
    }
})

app.get("/Asset/CharacterFetch.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/Asset/CharacterFetch.ashx?userId=" + req.query.userId,
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })

        } catch {
            res.status(500).end()
        }
    }
    else {
        console.log("\x1b[32m%s\x1b[0m", "<INFO> Getting the avatar of " + req.query.userId + " via /Asset/CharacterFetch.ashx")
        if (isNumeric(req.query.userId)) {
            var tempclothes = ";"
            if (filesystem.existsSync("./clothes/" + req.query.userId + ".json")) {
                var json = JSON.parse(filesystem.readFileSync("./clothes/" + req.query.userId + ".json"))
                if (json["asset"] != undefined) {
                    for (var i = 0; i < json["asset"].length; i++) {
                        if (i == json["asset"].length - 1) {
                            tempclothes = tempclothes + "http://reblox.zip/asset/?id=" + json["asset"][i]["id"]
                        }
                        else {
                            tempclothes = tempclothes + "http://reblox.zip/asset/?id=" + json["asset"][i]["id"] + ";"
                        }
                    }
                }
                if (tempclothes == ";") tempclothes = ""
                res.status(200).send("http://reblox.zip/Asset/BodyColors.ashx?userId=" + req.query.userId + tempclothes)
            }
            else {
                res.status(200).send("http://reblox.zip/Asset/BodyColors.ashx?userId=" + req.query.userId)
            }
        }
        else {
            res.status(400).end()
        }
    }

})

app.post("/Game/PlaceVisit.ashx", (_, res) => {
    res.status(200).end()
})

app.get("/Game/LoadPlaceInfo.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<INFO> Mid-2017 or earlier detected, using LoadPlaceInfo.ashx")
    if (filesystem.existsSync(privateKey)) {
        if (verbose == true && debuglevel == 2) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Signing the script as rbxsig and sending the script along with the rbxsig...")
        }
        res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from([0x0D, 0x0A]) + Buffer.from(filesystem.readFileSync("./game/LoadPlaceInfo.ashx", "utf8").replace(new RegExp("%userId%", "g"), userId), "utf8"), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + "%\r\n" + filesystem.readFileSync("./game/LoadPlaceInfo.ashx", "utf8").replace(new RegExp("%userId%", "g"), userId))
    }
    else {
        if (verbose == true && debuglevel == 2) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Private key not detected, sending the script...")
        }
        res.status(200).send(filesystem.readFileSync("./game/LoadPlaceInfo.ashx", "utf8").replace(new RegExp("%userId%", "g"), userId))
    }
})

app.get("/game/studio.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<INFO> Early-2015 or earlier detected, using Studio.ashx")
    if (filesystem.existsSync("./game/studio.ashx")) {
        if (filesystem.existsSync(privateKey)) {
            if (verbose == true && debuglevel == 2) {
                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Signing the script as rbxsig and sending the script along with the rbxsig...")
            }
            res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from([0x0D, 0x0A]) + Buffer.from(filesystem.readFileSync("./game/studio.ashx", "utf8").replace(new RegExp("{id}", "g"), userId), "utf8"), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + "%\r\n" + filesystem.readFileSync("./game/studio.ashx", "utf8").replace(new RegExp("{id}", "g"), userId))
        }
        else {
            if (verbose == true && debuglevel == 2) {
                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Private key not detected, sending the script...")
            }
            res.status(200).send(filesystem.readFileSync("./game/studio.ashx", "utf8").replace(new RegExp("{id}", "g"), userId))
        }
    }
})

app.get("/Game/PlaceSpecificScript.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (verbose) console.log("\x1b[32m%s\x1b[0m", "<INFO> Mid-2016 or earlier detected, using PlaceSpecificScript.ashx")
    if (filesystem.existsSync("./game/placespecificscript.ashx")) {
        if (filesystem.existsSync(privateKey)) {
            if (verbose == true && debuglevel == 2) {
                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Signing the script as rbxsig and sending the script along with the rbxsig...")
            }
            res.status(200).send((useNewSignatureFormat ? "--rbxsig%" : "%") + crypto.sign("SHA1", Buffer.from([0x0D, 0x0A]) + filesystem.readFileSync("./game/placespecificscript.ashx"), { key: filesystem.readFileSync(privateKey, "utf8"), padding: crypto.constants.RSA_PKCS1_PADDING }).toString("base64") + "%\r\n" + filesystem.readFileSync("./game/placespecificscript.ashx", "utf8"))
        }
        else {
            if (verbose == true && debuglevel == 2) {
                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Private key not detected, sending the script...")
            }
            res.status(200).send(filesystem.readFileSync("./game/placespecificscript.ashx", "utf8"))
        }
    }
})

// idk what does GetScriptState do, can anyone explain to me what these do???
app.get("/asset/GetScriptState.ashx", (_, res) => {
    res.status(200).send("0 0 0 0")
})

app.get("/gametransactions/getpendingtransactions/", (_, res) => {
    res.status(200).send("[]") //STUB
})

app.get("/Game/Tools/InsertAsset.ashx", (req, res) => {
    res.setHeader("content-type", "text/plain")
    res.setHeader("cache-control", "no-cache")
    var result = "<List></List>"
    var setpath = ""
    if (filesystem.existsSync("./sets")) {
        if (req.query.userid != undefined && isNumeric(req.query.userid)) {
            setpath = "./sets/u" + req.query.userid + ".xml"
        }
        else if (req.query.sid != undefined && isNumeric(req.query.sid)) {
            setpath = "./sets/s" + req.query.sid + ".xml"
        }
        else if (req.query.type == "base") {
            setpath = "./sets/base.xml"
        }
    }

    if (isNumeric(req.query.userid) == false && isNumeric(req.query.sid) == false && req.query.type != "base") {
        res.status(200).send(result)
        return
    }

    if (setpath != "" && filesystem.existsSync(setpath)) {
        result = filesystem.readFileSync(setpath)
        res.status(200).send(result)
    } else {
        if (isInternetAvailable) {
            var options = {
                host: "sets.pizzaboxer.xyz",
                port: 443,
                path: "/Game/Tools/InsertAsset.ashx" + req.originalUrl.replace(new RegExp("\/Game\/Tools\/InsertAsset\.ashx", "g"), ""),
                method: "GET"
            }

            https.get(options, (res1) => {
                if (verbose == true && debuglevel == 2) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending the request to sets.pizzaboxer.xyz")
                }
                res1.setEncoding("utf8")

                var httpresult = ""

                res1.on("data", (chunk) => {
                    httpresult += chunk
                })

                res1.on("end", () => {
                    result = httpresult
                    if (verbose == true && debuglevel == 2) {
                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Setting the result to the request result")
                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Status code: " + res1.statusCode)
                    }
                    res.status(200).send(result)
                })
            })
        }
    }

    
})

app.post("/Error/Dmp.ashx", (_, res) => {
    res.status(200).end() //STUB
})

app.post("/Error/Lua.ashx", (_, res) => {
    res.status(200).end() //STUB
})

app.post("/Error/Grid.ashx", (_, res) => {
    res.status(200).end() //STUB
})

app.get("/UploadMedia/UploadVideo.aspx", (_, res) => {
    res.status(200).send("Caught you recording ;)")
})

app.get("/game/ChatFilter.ashx", (_, res) => {
    res.send("True")
})

app.post("/Game/ChatFilter.ashx", (_, res) => {
    res.send("True")
})

app.get("/points/get-awardable/points", (_, res) => {
    res.status(200).send("{\"points\":\"0\"}") //STUB
})

app.get("/points/get-point-balance", (_, res) => {
    res.status(200).send("{\"success\": true, \"pointBalance\": 0}") //STUB
})

app.get("/v1/universes/:unid/users/:id/all-time", (_, res) => {
    res.status(200).send("{\"allTimeScore\": 0}") //STUB
})
app.get("/Game/Badge/IsBadgeDisabled.ashx", (_, res) => {
    res.status(200).send(0) //STUB
})

app.get("/v1.1/avatar-fetch", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/v1.1/avatar-fetch?userId=" + req.query.userId,
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })

        } catch {
            res.status(500).end()
        }
    }
    else {
        if (isNumeric(req.query.userId)) {
            console.log("\x1b[32m%s\x1b[0m", "<INFO> Getting the avatar of " + req.query.userId + " via /v1.1/avatar-fetch")
            var tempclothes = ""
            if (filesystem.existsSync("./clothes/" + req.query.userId + ".json")) {
                var json = JSON.parse(filesystem.readFileSync("./clothes/" + req.query.userId + ".json"))
                if (json["asset"] != undefined) {
                    for (var i = 0; i < json["asset"].length; i++) {
                        if (i == json["asset"].length - 1) {
                            tempclothes = tempclothes + json["asset"][i]["id"]
                        }
                        else {
                            tempclothes = tempclothes + json["asset"][i]["id"] + ","
                        }
                    }
                }
                res.status(200).send("{\"resolvedAvatarType\":\"" + json["bodyType"] + "\",\"accessoryVersionIds\":[" + tempclothes + "],\"equippedGearVersionIds\":[],\"backpackGearVersionIds\":[],\"bodyColorsUrl\":\"http://reblox.zip/Asset/BodyColors.ashx?userId=" + req.query.userId + "\",  \"bodyColors\":{\"HeadColor\":" + json["colors"]["headColor"] + ",\"LeftArmColor\":" + json["colors"]["leftArmColor"] + ",\"LeftLegColor\":" + json["colors"]["leftLegColor"] + ",\"RightArmColor\":" + json["colors"]["rightArmColor"] + ",\"RightLegColor\":" + json["colors"]["rightLegColor"] + ",\"TorsoColor\":" + json["colors"]["torsoColor"] + "},\"animations\":{},\"scales\":{\"Width\":1.0000,\"Height\":1.0000,\"Head\":1.0000,\"Depth\":1.00}}")
            }
            else {
                res.status(200).send("{\"resolvedAvatarType\":\"" + ((avatarR15) ? "R15" : "R6") + "\",\"accessoryVersionIds\":[],\"equippedGearVersionIds\":[],\"backpackGearVersionIds\":[],\"bodyColorsUrl\":\"http://reblox.zip/Asset/BodyColors.ashx?userId=" + req.query.userId + "\",  \"bodyColors\":{\"HeadColor\":194,\"LeftArmColor\":194,\"LeftLegColor\":194,\"RightArmColor\":194,\"RightLegColor\":194,\"TorsoColor\":194},\"animations\":{},\"scales\":{\"Width\":1.0000,\"Height\":1.0000,\"Head\":1.0000,\"Depth\":1.00}}")
            }
        }
        else {
            res.status(400).end()
        }
    }
})

async function getAssetType(assetid, callback) {
    var typefound = false
    if (filesystem.existsSync("./assettype.json")) {
        try {
            var jsonresult = JSON.parse(filesystem.readFileSync("./assettype.json", "utf8"))
            if (jsonresult[assetid.toString()] != undefined) {
                typefound = true
                return callback(jsonresult[assetid.toString()])
            }
            else {
                if (isInternetAvailable) {
                    var options = {
                        host: (proxyUrl != "" ? "catalog." + proxyUrl : "catalog.roblox.com"),
                        port: 443,
                        path: "/v1/catalog/items/" + assetid + "/details?itemType=asset",
                        method: "GET"
                    }
                    https.get(options, (res1) => {
                        var jsonresult = ""
                        res1.setEncoding("utf8")
                        res1.on("data", (chunk) => {
                            jsonresult += chunk
                        })
                        res1.on("end", () => {
                            if (jsonresult["assetType"] != undefined) {
                                return callback(jsonresult["assetType"])
                            }
                            else {
                                if (useAuth) {
                                    var options1 = {
                                        host: (proxyUrl != "" ? "assetdelivery." + proxyUrl : "assetdelivery.roblox.com"),
                                        port: 443,
                                        path: "/v1/assetId/" + assetid,
                                        method: "GET",
                                        headers: {
                                            "Cookie": ".ROBLOSECURITY=" + ROBLOSECURITY,
                                            "User-Agent": "RobloxStudio/WinInet"
                                        }
                                    }

                                    https.get(options1, (res) => {
                                        var result = ""
                                        res.setEncoding("utf8")

                                        res.on("data", (chunk) => {
                                            result += chunk
                                        })

                                        res.on("end", () => {
                                            if (res.headers["set-cookie"] != undefined) {
                                                var regex1 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)(;)")
                                                var match = regex1.exec(res.headers["set-cookie"])
                                                if (match.length > 0) {
                                                    ROBLOSECURITY = match[1].concat(match[2]).split(';')[0]
                                                    changeROBLOSECURITYOnLauncher(match[1].concat(match[2]).split(';')[0])
                                                }
                                            }
                                            var jsonresult1 = JSON.parse(result)

                                            if (jsonresult1["assetTypeId"] != undefined) {
                                                return callback(jsonresult1["assetTypeId"])
                                            }
                                            else {
                                                return callback(0)
                                            }
                                        })
                                    })
                                } else {
                                    return callback(0)
                                }
                            }
                        })
                    })
                } else {
                    return callback(0)
                }
            }
        }
        catch {
            return callback(0)
        }
    }
    else {
        if (isInternetAvailable) {
            var options = {
                host: (proxyUrl != "" ? "catalog." + proxyUrl : "catalog.roblox.com"),
                port: 443,
                path: "/v1/catalog/items/" + assetid + "/details?itemType=asset",
                method: "GET"
            }
            https.get(options, (res1) => {
                var jsonresult = ""
                res1.setEncoding("utf8")
                res1.on("data", (chunk) => {
                    jsonresult += chunk
                })
                res1.on("end", () => {
                    if (jsonresult["assetType"] != undefined) {
                        return callback(jsonresult["assetType"])
                    }
                    else {
                        if (useAuth) {
                            var options1 = {
                                host: (proxyUrl != "" ? "assetdelivery." + proxyUrl : "assetdelivery.roblox.com"),
                                port: 443,
                                path: "/v1/assetId/" + assetid,
                                method: "GET",
                                headers: {
                                    "Cookie": ".ROBLOSECURITY=" + ROBLOSECURITY,
                                    "User-Agent": "RobloxStudio/WinInet"
                                }
                            }

                            https.get(options1, (res) => {
                                var result = ""
                                res.setEncoding("utf8")

                                res.on("data", (chunk) => {
                                    result += chunk
                                })

                                res.on("end", () => {
                                    if (res.headers["set-cookie"] != undefined) {
                                        var regex1 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)(;)")
                                        var match = regex1.exec(res.headers["set-cookie"])
                                        if (match.length > 0) {
                                            ROBLOSECURITY = match[1].concat(match[2]).split(';')[0]
                                            changeROBLOSECURITYOnLauncher(match[1].concat(match[2]).split(';')[0])
                                        }
                                    }
                                    var jsonresult1 = JSON.parse(result)

                                    if (jsonresult1["assetTypeId"] != undefined) {
                                        return callback(jsonresult1["assetTypeId"])
                                    }
                                    else {
                                        return callback(0)
                                    }
                                })
                            })
                        } else {
                            return callback(0)
                        }
                    }
                })
            })
        } else {
            return callback(0)
        }
    }
}

app.get("/v1/avatar-rules", (req, res) => {
    if (filesystem.existsSync("./avatarrule.json")) {
        res.status(200).send(filesystem.readFileSync("./avatarrule.json", "utf8"))
    }
    else {
        res.status(200).send("{}")
    }
})

app.get("/v1/avatar-fetch", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/v1/avatar-fetch?userId=" + req.query.userId,
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })

        } catch {
            res.status(500).end()
        }
    }
    else {
        if (isNumeric(req.query.userId)) {
            var tempclothes = "{"
            if (filesystem.existsSync("./clothes/" + req.query.userId + ".json")) {
                console.log("\x1b[32m%s\x1b[0m", "<INFO> Getting the avatar of " + req.query.userId + " via /v1/avatar-fetch")
                cloth2021finished = false
                var json = JSON.parse(filesystem.readFileSync("./clothes/" + req.query.userId + ".json", "utf8"))
                var tempi = 0
                if (json["asset"] != undefined) {
                    for (var i = 0; i < json["asset"].length; i++) {
                        await getAssetType(json["asset"][i]["id"], (typenumber) => {
                            if (tempi == json["asset"].length - 1) {
                                tempclothes = tempclothes + "\"assetId\":" + json["asset"][tempi]["id"] + ",\"assetTypeId\":" + typenumber + "}"
                                cloth2021finished = true
                                sendWhenFinished(cloth2021finished, res, "{\"resolvedAvatarType\": \"" + json["bodyType"] + "\",\"equippedGearVersionIds\":[],\"backpackGearVersionIds\":[],\"assetAndAssetTypeIds\":[" + tempclothes + "],\"animationAssetIds\":{}, \"playerAvatarType\": \"" + json["bodyType"] + "\", \"bodyColors\": { \"headColorId\": " + json["colors"]["headColor"] + ", \"torsoColorId\": " + json["colors"]["torsoColor"] + ", \"rightArmColorId\": " + json["colors"]["rightArmColor"] + ", \"leftArmColorId\": " + json["colors"]["leftArmColor"] + ", \"rightLegColorId\": " + json["colors"]["rightLegColor"] + ", \"leftLegColorId\": " + json["colors"]["leftLegColor"] + "},\"scales\": { \"height\": 1.0000, \"width\": 1.0000, \"head\": 1.0000, \"depth\": 1.00, \"proportion\": 0.0000, \"bodyType\": 0.0000},\"emotes\":[]}")
                            }
                            else {
                                if (tempi < json["asset"].length) {
                                    tempclothes = tempclothes + "\"assetId\":" + json["asset"][tempi]["id"] + ",\"assetTypeId\":" + typenumber + "}, {"
                                }
                            }
                            tempi = tempi + 1
                        })
                    }
                } else {
                    cloth2021finished = true
                    sendWhenFinished(cloth2021finished, res, "{\"resolvedAvatarType\": \"" + json["bodyType"] + "\",\"equippedGearVersionIds\":[],\"backpackGearVersionIds\":[],\"assetAndAssetTypeIds\":[],\"animationAssetIds\":{}, \"playerAvatarType\": \"" + json["bodyType"] + "\", \"bodyColors\": { \"headColorId\": " + json["colors"]["headColor"] + ", \"torsoColorId\": " + json["colors"]["torsoColor"] + ", \"rightArmColorId\": " + json["colors"]["rightArmColor"] + ", \"leftArmColorId\": " + json["colors"]["leftArmColor"] + ", \"rightLegColorId\": " + json["colors"]["rightLegColor"] + ", \"leftLegColorId\": " + json["colors"]["leftLegColor"] + "},\"scales\": { \"height\": 1.0000, \"width\": 1.0000, \"head\": 1.0000, \"depth\": 1.00, \"proportion\": 0.0000, \"bodyType\": 0.0000},\"emotes\":[]}")
                }

            }
            else {
                res.status(200).send("{\"resolvedAvatarType\": \"" + ((avatarR15) ? "R15" : "R6") + "\",\"equippedGearVersionIds\":[],\"backpackGearVersionIds\":[],\"assetAndAssetTypeIds\":[],\"animationAssetIds\":{}, \"playerAvatarType\": \"" + ((avatarR15) ? "R15" : "R6") + "\", \"bodyColors\": { \"headColorId\": 144, \"torsoColorId\": 144, \"rightArmColorId\": 144, \"leftArmColorId\": 144, \"rightLegColorId\": 144, \"leftLegColorId\": 144},\"scales\": { \"height\": 1.0000, \"width\": 1.0000, \"head\": 1.0000, \"depth\": 1.00, \"proportion\": 0.0000, \"bodyType\": 0.0000},\"emotes\":[]}")
            }
        }
        else {
            res.status(400).end()
        }
    }
})

app.post("/friends/filter", async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/friends/filter",
                method: "POST",
                headers: {
                    "Cookie": req.headers["cookie"] != undefined ? req.headers["cookie"] : ""
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
        } catch {
            res.status(500).end()
        }
        req1.write(JSON.stringify(req.body))
        req1.end()
    }
    else {
        var originUserId = 0
        if (req.headers["cookie"] != undefined) {
            //incase there's other cookies as well
            if (req.headers["cookie"].includes(';')) {
                var regex1 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)(;)")
                var match1 = regex1.exec(req.headers["cookie"])

                if (match1 != null && match1.length > 0) {
                    var ROBLOSECURITYextracted = match1[0].slice(15, match1[0].length - 1)
                    var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)

                    if (typeof (extractedUserId) == "number") {
                        originUserId = extractedUserId
                    }
                    else {
                        res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
                        return
                    }
                }
                else {
                    res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
                    return
                }
            }
            else {

                var regex2 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)")
                var match = regex2.exec(req.headers["cookie"])

                if (match != null && match.length > 0) {
                    var ROBLOSECURITYextracted = match[0].slice(15, match[0].length)
                    var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)
                    if (typeof (extractedUserId) == "number") {
                        originUserId = extractedUserId
                    }
                    else {
                        res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
                        return
                    }
                }
                else {
                    res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
                    return
                }
            }
        }
        else {
            res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
            return
        }
        var verified = false
        var friendsExistsList = []
        var result = []
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else {
                        if (line.startsWith("<Friendship")) {
                            if (Array.isArray(req.body["otherUserIds"])) {
                                req.body["otherUserIds"].forEach((id) => {
                                    if (line.includes("Receiver=" + id + " ") || line.includes("Sender=" + id + ">")) {
                                        var matchvalue = new RegExp("<Friendship Receiver\=(.*?) Sender\=(.*?)>")
                                        var matches = matchvalue.exec(line)
                                        if (matches != null && matches.length > 0) {
                                            if (isNumeric(matches[1]) && isNumeric(matches[2])) {
                                                if (matches[1] == originUserId && matches[2] == id) {
                                                    if (friendsExistsList.includes((matches[2])) == false) {
                                                        friendsExistsList.push(matches[2])
                                                    }
                                                }
                                                else if (matches[2] == originUserId && matches[1] == id) {
                                                    if (friendsExistsList.includes((matches[1])) == false) {
                                                        friendsExistsList.push(matches[1])
                                                    }
                                                }
                                            }
                                        }
                                    }
                                })
                            }
                            else if (typeof (req.body["otherUserIds"]) == "string") {
                                if (line.includes("Receiver=" + req.body["otherUserIds"] + " ") || line.includes("Sender=" + req.body["otherUserIds"] + ">")) {
                                    var matchvalue = new RegExp("<Friendship Receiver\=(.*?) Sender\=(.*?)>")
                                    var matches = matchvalue.exec(line)
                                    if (matches != null && matches.length > 0) {
                                        if (isNumeric(matches[1]) && isNumeric(matches[2])) {
                                            if (matches[1] == originUserId && matches[2] == req.body["otherUserIds"]) {
                                                if (friendsExistsList.includes((matches[2])) == false) {
                                                    friendsExistsList.push(matches[2])
                                                }
                                            }
                                            else if (matches[2] == originUserId && matches[1] == req.body["otherUserIds"]) {
                                                if (friendsExistsList.includes((matches[1])) == false) {
                                                    friendsExistsList.push(matches[1])
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        else if (line.startsWith("<PlayerInformation")) {
                            var matchvalue2 = new RegExp("<PlayerInformation UserId\=(.*?) Username\=(.*?)>")
                            var match2 = matchvalue2.exec(line)

                            if (match2 != null && match2.length > 0) {
                                if (isNumeric(match2[1])) {
                                    if (friendsExistsList.includes(match2[1])) {
                                        result.push({ Id: parseInt(match2[1]), Username: match2[2], AvatarUri: "http://www.reblox.zip/avatar-thumbnail/image?userId=" + match2[1], AvatarFinal: true, isOnline: false })
                                    }
                                }
                            }
                        }
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    res.status(200).json(result)
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("[]")
            }
        }
        else {
            res.status(200).send("[]")
        }
    }
})

app.post("/users/filter-friends", async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/users/filter-friends",
                method: "POST",
                headers: {
                    "Cookie": req.headers["cookie"] != undefined ? req.headers["cookie"] : ""
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
        } catch {
            res.status(500).end()
        }
        req1.write(JSON.stringify(req.body))
        req1.end()
    }
    else {
        var originUserId = 0
        if (req.headers["requester"] == "Server" && req.ip == "::ffff:127.0.0.1") {
            originUserId = req.body["userId"] != undefined ? req.body["userId"] : 0
        }
        else {
            if (req.headers["cookie"] != undefined) {
                //incase there's other cookies as well
                if (req.headers["cookie"].includes(';')) {
                    var regex1 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)(;)")
                    var match1 = regex1.exec(req.headers["cookie"])

                    if (match1 != null && match1.length > 0) {
                        var ROBLOSECURITYextracted = match1[0].slice(15, match1[0].length - 1)
                        var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)

                        if (typeof (extractedUserId) == "number") {
                            originUserId = parseInt(extractedUserId)
                        }
                        else {
                            res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
                            return
                        }
                    }
                    else {
                        res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
                        return
                    }
                }
                else {

                    var regex2 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)")
                    var match = regex2.exec(req.headers["cookie"])

                    if (match != null && match.length > 0) {
                        var ROBLOSECURITYextracted = match[0].slice(15, match[0].length)
                        var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)
                        if (typeof (extractedUserId) == "number") {
                            originUserId = parseInt(extractedUserId)
                        }
                        else {
                            res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
                            return
                        }
                    }
                    else {
                        res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
                        return
                    }
                }
            }
            else {
                res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
                return
            }
        }
        var verified = false
        var friendsExistsList = []
        var informationList = []
        var result = []
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else {
                        if (line.startsWith("<Friendship")) {
                            if (Array.isArray(req.body["otherUserIds"])) {
                                req.body["otherUserIds"].forEach((id) => {
                                    if (line.includes("Receiver=" + id + " ") || line.includes("Sender=" + id + ">")) {
                                        var matchvalue = new RegExp("<Friendship Receiver\=(.*?) Sender\=(.*?)>")
                                        var matches = matchvalue.exec(line)
                                        if (matches != null && matches.length > 0) {
                                            if (isNumeric(matches[1]) && isNumeric(matches[2])) {
                                                if (matches[1] == originUserId && matches[2] == id) {
                                                    if (friendsExistsList.includes((matches[2])) == false) {
                                                        friendsExistsList.push(matches[2])
                                                        var index = informationList.find((arrayvalue) => arrayvalue["Id"]== matches[2])
                                                        if (index != undefined) {
                                                            result.push({ Id: parseInt(matches[2]), Username: index["Username"], AvatarUri: "http://www.reblox.zip/avatar-thumbnail/image?userId=" + matches[2], AvatarFinal: true, isOnline: false })
                                                        }
                                                    }
                                                }
                                                else if (matches[2] == originUserId && matches[1] == id) {
                                                    if (friendsExistsList.includes((matches[1])) == false) {
                                                        friendsExistsList.push(matches[1])
                                                        var index = informationList.find((arrayvalue) => arrayvalue["Id"] == matches[1])
                                                        if (index != undefined) {
                                                            result.push({ Id: parseInt(matches[1]), Username: index["Username"], AvatarUri: "http://www.reblox.zip/avatar-thumbnail/image?userId=" + matches[1], AvatarFinal: true, isOnline: false })
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                })
                            }
                            else if (typeof (req.body["otherUserIds"]) == "string") {
                                if (line.includes("Receiver=" + req.body["otherUserIds"] + " ") || line.includes("Sender=" + req.body["otherUserIds"] + ">")) {
                                    var matchvalue = new RegExp("<Friendship Receiver\=(.*?) Sender\=(.*?)>")
                                    var matches = matchvalue.exec(line)
                                    if (matches != null && matches.length > 0) {
                                        if (isNumeric(matches[1]) && isNumeric(matches[2])) {
                                            if (matches[1] == originUserId && matches[2] == req.body["otherUserIds"]) {
                                                if (friendsExistsList.includes((matches[2])) == false) {
                                                    friendsExistsList.push(matches[2])
                                                    var index = informationList.find((arrayvalue) => arrayvalue["Id"] == matches[2])
                                                    if (index != undefined) {
                                                        result.push({ Id: parseInt(matches[2]), Username: index["Username"], AvatarUri: "http://www.reblox.zip/avatar-thumbnail/image?userId=" + matches[2], AvatarFinal: true, isOnline: false })
                                                    }
                                                }
                                            }
                                            else if (matches[2] == originUserId && matches[1] == req.body["otherUserIds"]) {
                                                if (friendsExistsList.includes((matches[1])) == false) {
                                                    friendsExistsList.push(matches[1])
                                                    var index = informationList.find((arrayvalue) => arrayvalue["Id"] == matches[1])
                                                    if (index != undefined) {
                                                        result.push({ Id: parseInt(matches[1]), Username: index["Username"], AvatarUri: "http://www.reblox.zip/avatar-thumbnail/image?userId=" + matches[1], AvatarFinal: true, isOnline: false })
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        else if (line.startsWith("<PlayerInformation")) {
                            var matchvalue2 = new RegExp("<PlayerInformation UserId\=(.*?) Username\=(.*?)>")
                            var match2 = matchvalue2.exec(line) 

                            if (match2 != null && match2.length > 0) {
                                if (isNumeric(match2[1])) {
                                    if (friendsExistsList.includes(match2[1])) {
                                        result.push({ Id: parseInt(match2[1]), Username: match2[2], AvatarUri: "http://www.reblox.zip/avatar-thumbnail/image?userId=" + match2[1], AvatarFinal: true, isOnline: false })
                                    }
                                    else {
                                        informationList.push({ Id: parseInt(match2[1]), Username: match2[2]}) //basically a queue for future friendships
                                    }
                                }
                            }
                        }
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    res.status(200).json(result)
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("[]")
            }
        }
        else {
            res.status(200).send("[]")
        }
    }
})

app.get("/users/inventory/list-json", (req, res) => {
    res.status(200).send("{\"IsValid\": true, \"Data\":{\"TotalItems\":0,\"nextPageCursor\":null,\"previousPageCursor\":null,\"PageType\":\"inventory\",\"Items\":[]}}") //STUB
})

app.get("/v1/avatar", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")

    console.log("\x1b[32m%s\x1b[0m", "<INFO> Getting the avatar of " + userId + " via /v1/avatar")
    var tempclothes = "{"

    if (filesystem.existsSync("./clothes/" + userId + ".json")) {
        cloth2021finished = false
        var json = JSON.parse(filesystem.readFileSync("./clothes/" + userId + ".json", "utf8"))
        var tempi = 0
        if (json["asset"] != undefined) {
            for (var i = 0; i < json["asset"].length; i++) {
                await getAssetType(json["asset"][i]["id"], (typenumber) => {
                    if (tempi == json["asset"].length - 1) {
                        tempclothes = tempclothes + "\"assetId\":" + json["asset"][tempi]["id"] + ",\"assetTypeId\":" + typenumber + "}"
                        cloth2021finished = true
                        sendWhenFinished(cloth2021finished, res, "{\"resolvedAvatarType\": \"" + json["bodyType"] + "\",\"equippedGearVersionIds\":[],\"backpackGearVersionIds\":[],\"assetAndAssetTypeIds\":[" + tempclothes + "],\"animationAssetIds\":{}, \"playerAvatarType\": \"" + json["bodyType"] + "\", \"bodyColors\": { \"headColorId\": " + json["colors"]["headColor"] + ", \"torsoColorId\": " + json["colors"]["torsoColor"] + ", \"rightArmColorId\": " + json["colors"]["rightArmColor"] + ", \"leftArmColorId\": " + json["colors"]["leftArmColor"] + ", \"rightLegColorId\": " + json["colors"]["rightLegColor"] + ", \"leftLegColorId\": " + json["colors"]["leftLegColor"] + "},\"scales\": { \"height\": 1.0000, \"width\": 1.0000, \"head\": 1.0000, \"depth\": 1.00, \"proportion\": 0.0000, \"bodyType\": 0.0000},\"emotes\":[]}")
                    }
                    else {
                        if (tempi < json["asset"].length) {
                            tempclothes = tempclothes + "\"assetId\":" + json["asset"][tempi]["id"] + ",\"assetTypeId\":" + typenumber + "}, {"
                        }
                    }
                    tempi = tempi + 1
                })
            }
        } else {
            cloth2021finished = true
            sendWhenFinished(cloth2021finished, res, "{\"resolvedAvatarType\": \"" + json["bodyType"] + "\",\"equippedGearVersionIds\":[],\"backpackGearVersionIds\":[],\"assetAndAssetTypeIds\":[],\"animationAssetIds\":{}, \"playerAvatarType\": \"" + json["bodyType"] + "\", \"bodyColors\": { \"headColorId\": " + json["colors"]["headColor"] + ", \"torsoColorId\": " + json["colors"]["torsoColor"] + ", \"rightArmColorId\": " + json["colors"]["rightArmColor"] + ", \"leftArmColorId\": " + json["colors"]["leftArmColor"] + ", \"rightLegColorId\": " + json["colors"]["rightLegColor"] + ", \"leftLegColorId\": " + json["colors"]["leftLegColor"] + "},\"scales\": { \"height\": 1.0000, \"width\": 1.0000, \"head\": 1.0000, \"depth\": 1.00, \"proportion\": 0.0000, \"bodyType\": 0.0000},\"emotes\":[]}")
        }

    }
    else {
        res.status(200).send("{\"resolvedAvatarType\": \"" + ((avatarR15) ? "R15" : "R6") + "\",\"equippedGearVersionIds\":[],\"backpackGearVersionIds\":[],\"assetAndAssetTypeIds\":[],\"animationAssetIds\":{}, \"playerAvatarType\": \"" + ((avatarR15) ? "R15" : "R6") + "\", \"bodyColors\": { \"headColorId\": 144, \"torsoColorId\": 144, \"rightArmColorId\": 144, \"leftArmColorId\": 144, \"rightLegColorId\": 144, \"leftLegColorId\": 144},\"scales\": { \"height\": 1.0000, \"width\": 1.0000, \"head\": 1.0000, \"depth\": 1.00, \"proportion\": 0.0000, \"bodyType\": 0.0000},\"emotes\":[]}")
    }
})

app.post("/device/initialize", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("set-cookie", "RBXEventTrackerV2=21398")
    res.status(200).send("{ \"browserTrackerId\": 1, \"appDeviceIdentifier\": null }")
})

app.post("/v1/get-enrollments", (_, res) => {
    res.status(200).send("{\"data\":[]}") //STUB
})

app.post("/v1/enrollments", (_, res) => {
    res.status(200).send("{\"data\":[]}") //STUB
})

async function sendWhenFinished(bool, res, data) {
    if (bool == false) {
        await delay(100)
        sendWhenFinished(cloth2021finished, res, data)
    }
    else {
        res.status(200).send(data)
    }
}

app.post("/v2/outfits/create", (_, res) => {
    res.status(200).send("{}")
})

app.post("/v2/universes/:id/shutdown", (_, res) => {
    res.status(200).send("{}")
})

app.get("/v1/locales/supported-locales", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"supportedLocales\": [{\"id\": 1, \"locale\": \"en_us\", \"name\": \"English (United States)\", \"nativeName\": \"English (United States)\", \"language\": {\"id\": 41, \"name\": \"English\", \"nativeName\": \"English\", \"languageCode\": \"en\", \"isRightToLeft\": false}}]}")
})

app.get("/v1/locales/user-localization-locus-supported-locales", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"signupAndLogin\":{\"id\":1,\"locale\":\"en_us\",\"name\":\"English (United States)\",\"nativeName\":\"English (United States)\",\"language\":{\"id\":41,\"name\":\"English\",\"nativeName\":\"English\",\"languageCode\":\"en\",\"isRightToLeft\":false}},\"generalExperience\":{\"id\":1,\"locale\":\"en_us\",\"name\":\"English (United States)\",\"nativeName\":\"English (United States)\",\"language\":{\"id\":41,\"name\":\"English\",\"nativeName\":\"English\",\"languageCode\":\"en\",\"isRightToLeft\":false}},\"ugc\":{\"id\":1,\"locale\":\"en_us\",\"name\":\"English (United States)\",\"nativeName\":\"English (United States)\",\"language\":{\"id\":41,\"name\":\"English\",\"nativeName\":\"English\",\"languageCode\":\"en\",\"isRightToLeft\":false}},\"showRobloxTranslations\":true}")
})

app.get("/search-api/omni-search", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"searchResults\":[], \"nextPageToken\": null, \"filteredSearchQuery\": null, \"vertical\": \"Game\", \"sorts\": [{\"topicId\": \"Invalid\", \"treatmentType\": null, \"feedItemKey\": null, \"topicLayoutData\": {\"componentType\": \"GridTile\", \"numOfRows\": -1, \"minNumOfRows\": 0, \"enableCollectionLayout\": false, \"containedTile\": false, \"enableCollectionGrid\": true}}], \"paginationMethod\": \"Scroll\", \"sdui\": null}")
})

app.get("/v1/universes/:id/configuration", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")

    if (filesystem.existsSync("./games.json")) {
        var gamesjson = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

        if (gamesjson.length > 0) {
            var found = false
            gamesjson.forEach((game) => {
                if (game["id"] == req.params.id) {
                    found = true
                    res.status(200).send("{\"id\": " + req.params.id + ", \"name\": \"" + game["name"] + "\", \"description\": \"" + game["description"].replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") + "\", \"universeAvatarType\": \"PlayerChoice\", \"universeScaleType\": \"AllScales\",\"universeAnimationType\": \"PlayerChoice\", \"universeCollisionType\": \"OuterBox\", \"universeBodyType\": \"Standard\", \"universeJointPositioningType\": \"ArtistIntent\", \"isArchived\": " + game["isArchived"] + ", \"isFriendsOnly\": " + game["isFriendsOnly"] + ", \"genre\": \"" + game["genre"] + "\", \"playableDevices\": " + JSON.stringify(game["playableDevices"]) + ", \"isForSale\": false, \"price\": 0, \"studioAccessToApisAllowed\": " + game["studioAccessToApisAllowed"] + ", \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"privacyType\": \"" + game["privacyType"] + "\", \"fiatModerationStatus\": \"NotModerated\"}")
                    return
                }
            })
            if (found == false) res.status(200).send("{\"id\": " + req.params.id + ", \"name\": \"ReLive Place\", \"universeAvatarType\": \"PlayerChoice\", \"universeScaleType\": \"AllScales\",\"universeAnimationType\": \"PlayerChoice\", \"universeCollisionType\": \"OuterBox\", \"universeBodyType\": \"Standard\", \"universeJointPositioningType\": \"ArtistIntent\", \"isArchived\": false, \"isFriendsOnly\": false, \"genre\": \"Tutorial\", \"playableDevices\": [\"Computer\", \"Phone\", \"Tablet\"], \"isForSale\": false, \"studioAccessToApisAllowed\": true, \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"privacyType\": \"Public\", \"fiatModerationStatus\": \"NotModerated\"}")
        }
    }
    else {
        res.status(200).send("{\"id\": " + req.params.id + ", \"name\": \"ReLive Place\", \"universeAvatarType\": \"PlayerChoice\", \"universeScaleType\": \"AllScales\",\"universeAnimationType\": \"PlayerChoice\", \"universeCollisionType\": \"OuterBox\", \"universeBodyType\": \"Standard\", \"universeJointPositioningType\": \"ArtistIntent\", \"isArchived\": false, \"isFriendsOnly\": false, \"genre\": \"Tutorial\", \"playableDevices\": [\"Computer\", \"Phone\", \"Tablet\"], \"isForSale\": false, \"studioAccessToApisAllowed\": true, \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"privacyType\": \"Public\", \"fiatModerationStatus\": \"NotModerated\"}")
    }
})

app.get("/v2/universes/:id/configuration", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")

    if (filesystem.existsSync("./games.json")) {
        var gamesjson = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

        if (gamesjson.length > 0) {
            var found = false
            gamesjson.forEach((game) => {
                if (game["id"] == req.params.id) {
                    found = true
                    res.status(200).send("{\"id\": " + req.params.id + ", \"name\": \"" + game["name"] + "\", \"description\": \"" + game["description"].replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") + "\", \"universeAvatarType\": \"PlayerChoice\", \"universeScaleType\": \"AllScales\",\"universeAnimationType\": \"PlayerChoice\", \"universeCollisionType\": \"OuterBox\", \"universeBodyType\": \"Standard\", \"universeJointPositioningType\": \"ArtistIntent\", \"isArchived\": " + game["isArchived"] + ", \"isFriendsOnly\": " + game["isFriendsOnly"] + ", \"genre\": \"" + game["genre"] + "\", \"playableDevices\": " + JSON.stringify(game["playableDevices"]) + ", \"isForSale\": false, \"price\": 0, \"studioAccessToApisAllowed\": " + game["studioAccessToApisAllowed"] + ", \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"privacyType\": \"" + game["privacyType"] + "\", \"fiatModerationStatus\": \"NotModerated\"}")
                    return
                }
            })
            if (found == false) res.status(200).send("{\"id\": " + req.params.id + ", \"name\": \"ReLive Place\", \"universeAvatarType\": \"PlayerChoice\", \"universeScaleType\": \"AllScales\",\"universeAnimationType\": \"PlayerChoice\", \"universeCollisionType\": \"OuterBox\", \"universeBodyType\": \"Standard\", \"universeJointPositioningType\": \"ArtistIntent\", \"isArchived\": false, \"isFriendsOnly\": false, \"genre\": \"Tutorial\", \"playableDevices\": [\"Computer\", \"Phone\", \"Tablet\"], \"isForSale\": false, \"studioAccessToApisAllowed\": true, \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"privacyType\": \"Public\", \"fiatModerationStatus\": \"NotModerated\"}")
        }
    }
    else {
        res.status(200).send("{\"id\": " + req.params.id + ", \"name\": \"ReLive Place\", \"universeAvatarType\": \"PlayerChoice\", \"universeScaleType\": \"AllScales\",\"universeAnimationType\": \"PlayerChoice\", \"universeCollisionType\": \"OuterBox\", \"universeBodyType\": \"Standard\", \"universeJointPositioningType\": \"ArtistIntent\", \"isArchived\": false, \"isFriendsOnly\": false, \"genre\": \"Tutorial\", \"playableDevices\": [\"Computer\", \"Phone\", \"Tablet\"], \"isForSale\": false, \"studioAccessToApisAllowed\": true, \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"privacyType\": \"Public\", \"fiatModerationStatus\": \"NotModerated\"}")
    }
})

app.get("/v1/universes/:id/icon", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var found1 = false
    var imageId = 133293265
    if (filesystem.existsSync("./gametemplates.json")) {
        var jsondata = JSON.parse("{\"data\": [" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]}")

        if (jsondata["data"].length > 0) {
            jsondata["data"].forEach((template) => {
                if (template["universe"]["id"] == req.params.id) {
                    found1 = true
                    imageId = template["universe"]["rootPlaceId"]
                    return
                }
            })
        }
    }

    if (found1 == false) {
        if (filesystem.existsSync("./games.json")) {
            var jsondata = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

            if (jsondata.length > 0) {
                jsondata.forEach((game) => {
                    if (game["id"] == req.params.id) {
                        imageId = game["rootPlaceId"]
                        return
                    }
                })
            }
        }
    }

    if (filesystem.existsSync("./icons/" + imageId + ".png") == false) imageId = 133293265
    res.status(200).send("{\"imageId\":" + imageId + ", \"isApproved\":true}")
})

app.get("/Asset/BodyColors.ashx", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/Asset/BodyColors.ashx?userId=" + req.query.userId,
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "text/plain")
                    res.status(res1.statusCode).send(data)
                })
            })

        } catch {
            res.status(500).end()
        }
    }
    else {
        if (isNumeric(req.query.userId)) {
            if (filesystem.existsSync("./clothes/" + req.query.userId + ".json")) {
                var json = JSON.parse(filesystem.readFileSync("./clothes/" + req.query.userId + ".json", "utf8"))
                res.setHeader("content-type", "text/plain")
                res.status(200).send("<roblox xmlns:xmime=\"http://www.w3.org/2005/05/xmlmime\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xsi:noNamespaceSchemaLocation=\"http://www.roblox.com/roblox.xsd\" version=\"4\">\r\n <External>null</External>\r\n <External>nil</External>\r\n <Item class=\"BodyColors\">\r\n  <Properties>\r\n   <int name=\"HeadColor\">" + json["colors"]["headColor"] + "</int>\r\n   <int name=\"LeftArmColor\">" + json["colors"]["leftArmColor"] + "</int>\r\n   <int name=\"LeftLegColor\">" + json["colors"]["leftLegColor"] + "</int>\r\n   <string name=\"Name\">Body Colors</string>\r\n   <int name=\"RightArmColor\">" + json["colors"]["rightArmColor"] + "</int>\r\n   <int name=\"RightLegColor\">" + json["colors"]["rightLegColor"] + "</int>\r\n   <int name=\"TorsoColor\">" + json["colors"]["torsoColor"] + "</int>\r\n   <bool name=\"archivable\">true</bool>\r\n  </Properties>\r\n </Item>\r\n</roblox>")
            }
            else {
                res.setHeader("content-type", "text/plain")
                res.status(200).send("<roblox xmlns:xmime=\"http://www.w3.org/2005/05/xmlmime\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xsi:noNamespaceSchemaLocation=\"http://www.roblox.com/roblox.xsd\" version=\"4\"> <External>null</External> <External>nil</External> <Item class=\"BodyColors\"> <Properties> <int name=\"HeadColor\">194</int> <int name=\"LeftArmColor\">194</int> <int name=\"LeftLegColor\">194</int> <string name=\"Name\">Body Colors</string> <int name=\"RightArmColor\">194</int> <int name=\"RightLegColor\">194</int> <int name=\"TorsoColor\">194</int> <bool name=\"archivable\">true</bool> </Properties> </Item> </roblox>")
            }
        }
        else {
            res.status(400).end()
        }
    }
})

app.post("/userblock/blockuser", async (req, res) => {
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/userblock/blockuser",
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Cookie": req.headers["cookie"] != undefined ? req.headers["cookie"] : ""
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(JSON.stringify(req.body))
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        res.setHeader("content-type", "application/json; charset=utf-8")
        var originUserId = 0
        if (req.headers["requester"] == "Server" && req.ip == "::ffff:127.0.0.1") {
            originUserId = req.body.blockerId
            req.body.userId = req.body.blockeeId
        }
        else {
            if (req.headers["cookie"] != undefined) {
                //incase there's other cookies as well
                if (req.headers["cookie"].includes(';')) {
                    var regex1 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)(;)")
                    var match1 = regex1.exec(req.headers["cookie"])

                    if (match1 != null && match1.length > 0) {
                        var ROBLOSECURITYextracted = match1[0].slice(15, match1[0].length - 1)
                        var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)

                        if (typeof (extractedUserId) == "number") {
                            originUserId = extractedUserId
                        }
                        else {
                            if (req.query.userId == undefined) {
                                res.status(401).json({ success: false, message: "Failure" })
                                return
                            }
                        }
                    }
                    else {
                        res.status(401).json({ success: false, message: "Failure" })
                        return
                    }
                }
                else {

                    var regex2 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)")
                    var match = regex2.exec(req.headers["cookie"])

                    if (match != null && match.length > 0) {
                        var ROBLOSECURITYextracted = match[0].slice(15, match[0].length)
                        var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)
                        if (typeof (extractedUserId) == "number") {
                            originUserId = extractedUserId
                        }
                        else {
                            if (req.query.userId == undefined) {
                                res.status(401).json({ success: false, message: "Failure" })
                                return
                            }
                        }
                    }
                    else {
                        res.status(401).json({ success: false, message: "Failure" })
                        return
                    }
                }
            }
            else {
                if (req.query.userId == undefined) {
                    res.status(401).json({ success: false, message: "Failure" })
                    return
                }
            }   
        }
        console.log("\x1b[32m%s\x1b[0m", "<INFO> Breaking a friendship and blocking between " + originUserId + " and " + req.body.userId + "...")
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })
                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line == "<Friendship Receiver=" + originUserId + " Sender=" + req.body.userId + ">" || line == "<Friendship Receiver=" + req.body.userId + " Sender=" + originUserId + ">") {
                        replacementtext = line
                        break
                    }
                    else if (line == "<UserBlock Blocked=" + req.body.userId + " Blocker=" + originUserId + ">") {
                        if (req.headers["requester"] == "Server" && req.ip == "::ffff:127.0.0.1") {
                            replacementtext = line
                            break
                        }
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        if (replacementtext.startsWith("<Friendship")) {
                            filesystem.writeFileSync(RBDFpath, filesystem.readFileSync(RBDFpath, "utf-8").replace(new RegExp(escapeRegExp(replacementtext + "\r\n"), "g"), "<UserBlock Blocked=" + req.body.userId + " Blocker=" + originUserId + ">\r\n"))
                        }
                        else {
                            filesystem.writeFileSync(RBDFpath, filesystem.readFileSync(RBDFpath, "utf-8").replace(new RegExp(escapeRegExp(replacementtext + "\r\n"), "g"), ""))
                        }
                    }
                    else {
                        filesystem.appendFileSync(RBDFpath, "<UserBlock Blocked=" + req.body.userId + " Blocker=" + originUserId + ">\r\n")
                    }
                }
                else {
                    res.status(500).end()
                }
            }
            res.status(200).end()
        }
        else {
            res.status(200).end()
        }
    }
})

app.post("/userblock/unblock", async (req, res) => {
    console.log("\x1b[32m%s\x1b[0m", "<INFO> Breaking a friendship and blocking between " + req.query.firstUserId + " and " + req.query.secondUserId + "...")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/userblock/blockuser",
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Cookie": req.headers["cookie"] != undefined ? req.headers["cookie"] : ""
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(JSON.stringify(req.body))
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        res.setHeader("content-type", "application/json; charset=utf-8")
        var originUserId = 0
        if (req.headers["cookie"] != undefined) {
            //incase there's other cookies as well
            if (req.headers["cookie"].includes(';')) {
                var regex1 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)(;)")
                var match1 = regex1.exec(req.headers["cookie"])

                if (match1 != null && match1.length > 0) {
                    var ROBLOSECURITYextracted = match1[0].slice(15, match1[0].length - 1)
                    var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)

                    if (typeof (extractedUserId) == "number") {
                        originUserId = extractedUserId
                    }
                    else {
                        if (req.query.userId == undefined) {
                            res.status(401).json({ success: false, message: "Failure" })
                            return
                        }
                    }
                }
                else {
                    res.status(401).json({ success: false, message: "Failure" })
                    return
                }
            }
            else {

                var regex2 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)")
                var match = regex2.exec(req.headers["cookie"])

                if (match != null && match.length > 0) {
                    var ROBLOSECURITYextracted = match[0].slice(15, match[0].length)
                    var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)
                    if (typeof (extractedUserId) == "number") {
                        originUserId = extractedUserId
                    }
                    else {
                        if (req.query.userId == undefined) {
                            res.status(401).json({ success: false, message: "Failure" })
                            return
                        }
                    }
                }
                else {
                    res.status(401).json({ success: false, message: "Failure" })
                    return
                }
            }
        }
        else {
            if (req.query.userId == undefined) {
                res.status(401).json({ success: false, message: "Failure" })
                return
            }
        }
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })
                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line == "<UserBlock Blocked=" + req.body.userId + " Blocker=" + originUserId + ">") {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        filesystem.writeFileSync(RBDFpath, filesystem.readFileSync(RBDFpath, "utf-8").replace(new RegExp(escapeRegExp(replacementtext + "\r\n"), "g"), ""))
                    }
                    else {
                        res.status(404).json({ success: false })
                    }
                }
                else {
                    res.status(500).end()
                }
            }
            res.status(200).end()
        }
        else {
            res.status(200).end()
        }
    }
})
app.get("/userblock/getblockedusers", async (req, res) => {
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: req.originalUrl,
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Cookie": req.headers["cookie"] != undefined ? req.headers["cookie"] : ""
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(JSON.stringify(req.body))
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        res.setHeader("content-type", "application/json; charset=utf-8")
       
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                var blockedUserIds = []
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })
                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.startsWith("<UserBlock ") && line.endsWith("Blocker=" + req.query.userId + ">")) {
                        var regex = new RegExp(/<UserBlock Blocked\=(.*?) Blocker=(.*?)>/)
                        var match = regex.exec(line)

                        if (match != null) {
                            blockedUserIds.push(match[1])
                        }
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    res.status(200).json({ success: true, userList: blockedUserIds, total: blockedUserIds.length })
                }
                else {
                    res.status(500).json({ success: false })
                }
            }
            else {
                res.status(200).json({ success: true, userList: [], total: 0 })
            }
        }
        else {
            res.status(200).json({ success: true, userList: [], total: 0 })
        }
    }
})

app.get("/universal-app-configuration/v1/behaviors/studio/content", (_, res) => {
    res.status(200).send("{}")
})

app.get("/guac-v2/v1/bundles/studio", (req, res) => {
    res.status(200).send("{}")
})


app.post("/v1/avatar/set-avatar", (req, res) => {
    //custom api for ReLive

    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/v1/avatar/set-avatar?userId=" + req.query.userId + (req.query.username != undefined ? "&username=" + encodeURIComponent(req.query.username) : ""),
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Token": req.headers["x-token"] != undefined ? req.headers["x-token"] : 0
                }
            }

            var request1 = http.request(options, (res1) => {
                res1.on("end", () => {
                    res.status(res1.statusCode).end()
                })
            })
            request1.on("error", (err) => {
                if (verbose) {
                    console.log("\x1b[31m%s\x1b[0m", "<ERROR> " + err)
                }
                res.status(500).end()
            })
            request1.write(JSON.stringify(req.body))
            request1.end()
        } catch {
            res.status(500).end()
        }
    }
    else {
        try {
            if (req.headers["x-token"] != undefined) {
                if (crypto.verify("SHA1", JSON.stringify(req.body), publicKeyObj, Buffer.from(req.headers["x-token"], "base64"))) {
                    if (isNumeric(req.query.userId)) {
                        if (req.query.username != undefined) memoryUsers.push({ "userId": req.query.userId, "username": decodeURIComponent(req.query.username) })
                        console.log("\x1b[32m%s\x1b[0m", "<INFO> Saving the avatar of " + req.query.userId + " to file...")
                        if (filesystem.existsSync("./clothes") == false) filesystem.mkdirSync("./clothes")
                        if (filesystem.existsSync("./clothes/" + req.query.userId + ".json")) filesystem.unlinkSync("./clothes/" + req.query.userId + ".json")
                        filesystem.writeFileSync("./clothes/" + req.query.userId + ".json", JSON.stringify(req.body))
                        res.status(200).end()
                    }
                    else {
                        res.status(400).end()
                        if (verbose == true && debuglevel == 2) {
                            if (verbose) { console.log("\x1b[33m%s\x1b[0m", "<WARN> Rejected " + req.ip + " because the User ID is invalid") }
                        }
                    }
                }
                else {
                    if (verbose == true && debuglevel == 2) {
                        if (verbose) { console.log("\x1b[33m%s\x1b[0m", "<WARN> Rejected " + req.ip + " because the X-Token doesn't match the generated version") }
                    }
                    res.status(500).send("{\"errors\": [{\"code\": 0, \"message\": \"Invalid verification\"}]}")
                }
            }
            else {
                if (verbose == true && debuglevel == 2) {
                    if (verbose) { console.log("\x1b[33m%s\x1b[0m", "<WARN> Rejected " + req.ip + " because the request is missing X-Token") }
                }
                res.status(500).send("{\"errors\": [{\"code\": 0, \"message\": \"Invalid verification\"}]}")
            }

        } catch (ex) {
            res.status(500).end()
            console.error(ex)
        }
    }
})

app.post("/universes/create", async (req, res) => {
    var universeId = 1
    var placeId = 1
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (filesystem.existsSync("./games.json")) {
        var json = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))
        var previousgame = undefined
        json.forEach((game) => {
            if (game["id"] == universeId || (previousgame != undefined && previousgame["id"] == universeId)) {
                universeId++
            }
            previousgame = game
        })
    }
    if (filesystem.existsSync("./gametemplates.json")) {
        var json = JSON.parse("[" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]")
        var previousgame = undefined
        json.forEach((game) => {
            if (game["universe"]["id"] == universeId || (previousgame != undefined && previousgame["universe"]["id"] == universeId)) {
                universeId++
            }
            previousgame = game
        })
    }
    if (filesystem.existsSync("./assets")) {
        var list = await filesystem.readdirSync("./assets")

        for (var i = 0; i < list.length; i++) {
            list[i] = list[i].replace(new RegExp("\.[^/.]+$"), "")
        }
        list.sort(function (a, b) { return a - b })
        for (var i = 0; i < list.length; i++) {
            if (list[i] == placeId) {
                placeId++
            }
        }
    }
    if (filesystem.existsSync("./uploads")) {
        var list = filesystem.readdirSync("./uploads")

        list.sort(function (a, b) { return a - b })

        for (var i = 0; i < list.length; i++) {
            if (list[i] == placeId) {
                placeId++
            }
        }
    }

    assetPackList.forEach((pathAsset) => {
        var list = filesystem.readdirSync(pathAsset)

        for (var i = 0; i < list.length; i++) {
            list[i] = list[i].replace(new RegExp("\.[^/.]+$"), "")
        }
        list.sort(function (a, b) { return a - b })
        for (var i = 0; i < list.length; i++) {
            if (list[i] == placeId) {
                placeId++
            }
        }
    })

    if (allowUploadFiles) {
        if (typeof (req.body["templatePlaceIdToUse"]) == "number" && isNaN(req.body["templatePlaceIdToUse"]) == false) {
            var marketplace = filesystem.readFileSync("./marketplace.json", "utf8")
            var games = filesystem.readFileSync("./games.json", "utf8")
            var marketplacejson = JSON.parse(marketplace)
            var gamesjson = JSON.parse(games)

            if (debuglevel == 2 && verbose == true) {
                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Adding template data to marketplace.json and games.json")
            }
            gamesjson.push({ id: universeId, name: "Baseplate", description: "", "isArchived": false, "rootPlaceId": placeId, isActive: false, genre: "All", isFriendsOnly: false, playableDevices: ["Computer", "Phone", "Tablet"], studioAccessToApisAllowed: false, privacyType: "Private", creatorType: "User", creatorTargetId: userId, creatorName: username, created: new Date(Date.now()).toISOString(), updated: new Date(Date.now()).toISOString() })
            marketplacejson.push({ id: placeId, name: "Baseplate", description: "", assetType: 9, imageId: placeId, robux: 0, creatorTargetId: userId, creatorName: username })

            var gamesrecompiled = JSON.stringify(gamesjson, null, 4)
            var marketplacerecompiled = JSON.stringify(marketplacejson, null, 4)

            if (debuglevel == 2 && verbose == true) {
                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Overwriting marketplace.json and games.json with new values.")
            }
            if (filesystem.existsSync("./marketplace.json")) filesystem.unlinkSync("./marketplace.json");
            filesystem.writeFileSync("./marketplace.json", marketplacerecompiled);
            if (filesystem.existsSync("./games.json")) filesystem.unlinkSync("./games.json");
            filesystem.writeFileSync("./games.json", gamesrecompiled);
            if (filesystem.existsSync("./defaulticons")) {
                var icons = filesystem.readdirSync("./defaulticons")
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Copying one of the default icons to ./icons")
                }
                if (icons.length > 0) {
                    if (filesystem.existsSync("./icons") == false) filesystem.mkdirSync("./icons");
                    filesystem.writeFileSync("./icons/" + placeId + ".png", filesystem.readFileSync("./defaulticons/" + icons[Math.floor(Math.random() * ((icons.length - 1) - 0))]))
                }
            }
            if (filesystem.existsSync("./uploads/" + placeId)) {
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Overwriting place " + placeId + " with the template")
                }
                filesystem.unlinkSync("./uploads/" + placeId)
                if (filesystem.existsSync("./assets/" + req.body["templatePlaceIdToUse"] + ".rbxl")) {
                    filesystem.writeFileSync("./uploads/" + placeId, filesystem.readFileSync("./assets/" + req.body["templatePlaceIdToUse"] + ".rbxl"))
                }
                else {
                    getAsset(req.body["templatePlaceIdToUse"], false, "", (result) => {
                        filesystem.writeFileSync("./uploads/" + placeId, result[0])
                    })
                }
            }
            else {
                if (filesystem.existsSync("./assets/" + req.body["templatePlaceIdToUse"] + ".rbxl")) {
                    filesystem.writeFileSync("./uploads/" + placeId, filesystem.readFileSync("./assets/" + req.body["templatePlaceIdToUse"] + ".rbxl"))
                }
                else {
                    getAsset(req.body["templatePlaceIdToUse"], false, "", (result) => {
                        filesystem.writeFileSync("./uploads/" + placeId, result[0])
                    })
                }
            }
        }
    }
    if (forceCanManageTrue) {
        res.status(200).send("{ \"UniverseId\": 2, \"RootPlaceId\": 1818 }")
    }
    else {
        res.status(200).send("{ \"UniverseId\": " + universeId + ", \"RootPlaceId\": " + placeId + " }")
    }
})

app.post("/v1/universes/:id/deactivate", (req, res) => {
    if (filesystem.existsSync("./games.json")) {
        var jsondata = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

        if (jsondata.length > 0) {
            for (var i = 0; i < jsondata.length; i++) {
                if (jsondata[i]["id"] == req.params.id) {
                    jsondata[i]["isActive"] = false
                    jsondata[i]["privacyType"] = "Private"
                    break
                }
            }

            var jsondatarecompiled = JSON.stringify(jsondata, null, 4)

            filesystem.unlinkSync("./games.json")

            filesystem.writeFileSync("./games.json", jsondatarecompiled)
        }
    }

    res.status(200).send("{}")
})

app.post("/v1/universes/:id/activate", (req, res) => {
    if (filesystem.existsSync("./games.json")) {
        var jsondata = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

        if (jsondata.length > 0) {
            for (var i = 0; i < jsondata.length; i++) {
                if (jsondata[i]["id"] == req.params.id) {
                    jsondata[i]["isActive"] = true
                    jsondata[i]["privacyType"] = "Public"
                    break
                }
            }

            var jsondatarecompiled = JSON.stringify(jsondata, null, 4)

            filesystem.unlinkSync("./games.json")

            filesystem.writeFileSync("./games.json", jsondatarecompiled)
        }
    }

    res.status(200).send("{}")
})

app.get("/places/:id/update", (_, res) => {
    res.send("<pre>*insert edit place here*</pre>") //STUB
})

app.get("/universes/configure", (_, res) => {
    res.send("<pre>*insert edit universe here*</pre>") //STUB
})

app.get("/games/:id", (_, res) => {
    res.send("<pre>*insert game page here*</pre>") //STUB
})
app.get("/v1/places/:id/teamcreate/active_session/members", (req, res) => {
    res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
})
app.post("/ide/places/createV2", async (req, res) => {
    var placeId = 1
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    if (filesystem.existsSync("./assets")) {
        var list = await filesystem.readdirSync("./assets")

        for (var i = 0; i < list.length; i++) {
            list[i] = list[i].replace(new RegExp("\.[^/.]+$"), "")
        }
        list.sort(function (a, b) { return a - b })
        for (var i = 0; i < list.length; i++) {
            if (list[i] == placeId) {
                placeId++
            }
        }
    }
    if (filesystem.existsSync("./uploads")) {
        var list = filesystem.readdirSync("./uploads")

        list.sort(function (a, b) { return a - b })

        for (var i = 0; i < list.length; i++) {
            if (list[i] == placeId) {
                placeId++
            }
        }
    }

    assetPackList.forEach((pathAsset) => {
        var list = filesystem.readdirSync(pathAsset)

        for (var i = 0; i < list.length; i++) {
            list[i] = list[i].replace(new RegExp("\.[^/.]+$"), "")
        }
        list.sort(function (a, b) { return a - b })
        for (var i = 0; i < list.length; i++) {
            if (list[i] == placeId) {
                placeId++
            }
        }
    })
    if (allowUploadFiles) {
        if (isNumeric(req.query.templatePlaceIdToUse)) {
            var marketplace = filesystem.readFileSync("./marketplace.json", "utf8")
            var games = filesystem.readFileSync("./games.json", "utf8")
            var marketplacejson = JSON.parse(marketplace)
            var gamesjson = JSON.parse(games)

            gamesjson.push({ id: req.query.universeId, name: "Baseplate", description: "", "isArchived": false, "rootPlaceId": placeId, isActive: false, genre: "All", isFriendsOnly: false, playableDevices: ["Computer", "Phone", "Tablet"], studioAccessToApisAllowed: false, privacyType: "Private", creatorType: "User", creatorTargetId: userId, creatorName: username, created: (new Date(Date.now()).toISOString()), updated: (new Date(Date.now()).toISOString()) })
            marketplacejson.push({ id: placeId, name: "Baseplate", description: "", assetType: 9, imageId: placeId, robux: 0, creatorTargetId: userId, creatorName: username })

            var gamesrecompiled = JSON.stringify(gamesjson, null, 4)
            var marketplacerecompiled = JSON.stringify(marketplacejson, null, 4)

            if (filesystem.existsSync("./marketplace.json")) filesystem.unlinkSync("./marketplace.json")
            filesystem.writeFileSync("./marketplace.json", marketplacerecompiled)
            if (filesystem.existsSync("./games.json")) filesystem.unlinkSync("./games.json")
            filesystem.writeFileSync("./games.json", gamesrecompiled)

            if (filesystem.existsSync("./defaulticons")) {
                var icons = filesystem.readdirSync("./defaulticons")

                if (icons.length > 0) {
                    if (filesystem.existsSync("./icons") == false) filesystem.mkdirSync("./icons");
                    filesystem.writeFileSync("./icons/" + placeId + ".png", filesystem.readFileSync("./defaulticons/" + icons[Math.floor(Math.random() * ((icons.length - 1) - 0))]))
                }
            }

            if (filesystem.existsSync("./uploads/" + placeId)) {
                filesystem.unlinkSync("./uploads/" + placeId)
                if (filesystem.existsSync("./assets/" + req.query.templatePlaceIdToUse + ".rbxl")) {
                    filesystem.writeFileSync("./uploads/" + placeId, filesystem.readFileSync("./assets/" + req.query.templatePlaceIdToUse + ".rbxl"))
                }
                else {
                    getAsset(req.query.templatePlaceIdToUse, false, "", (result) => {
                        filesystem.writeFileSync("./uploads/" + placeId, result)
                    })
                }
            }
            else {
                if (filesystem.existsSync("./assets/" + req.query.templatePlaceIdToUse + ".rbxl")) {
                    filesystem.writeFileSync("./uploads/" + placeId, filesystem.readFileSync("./assets/" + req.query.templatePlaceIdToUse + ".rbxl"))
                }
                else {
                    getAsset(req.query.templatePlaceIdToUse, false, "", (result) => {
                        filesystem.writeFileSync("./uploads/" + placeId, result)
                    })
                }
            }
        }
    }
    if (forceCanManageTrue) {
        res.status(200).send("{\"Success\":true, \"PlaceId\":1818}")
    }
    else {
        res.status(200).send("{\"Success\":true, \"PlaceId\":" + placeId + "}")
    }
})

app.post("/v1/usernames/users", (req, res) => {
    var edit = ""
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (req.body["usernames"] != undefined) {
        req.body["usernames"].forEach((username1) => {
            if (typeof (username1) == "string") {
                if (username1 == username) {

                    if (username1 == req.body["usernames"][req.body["usernames"].length - 1]) {
                        edit += "{\"requestedUsername\": \"" + username1 + "\", \"hasVerifiedBadge\": false, \"id\": " + id + ", \"name\":\"" + username + "\", \"displayName\": \"" + username + "\" }"
                    }
                    else {
                        edit += "{\"requestedUsername\": \"" + username1 + "\", \"hasVerifiedBadge\": false, \"id\": " + id + ", \"name\":\"" + username + "\", \"displayName\": \"" + username + "\" }, "
                    }
                }
                else {
                    if (joining) {
                        try {
                            var options = {
                                host: ip,
                                port: 80,
                                path: "/users/" + username1,
                                method: "GET"
                            }

                            http.get(options, (res1) => {
                                res1.setEncoding("utf-8")
                                var data = ""
                                res1.on("data", (chunk) => {
                                    data += chunk
                                })
                                res1.on("end", () => {
                                    if (data != "{\"data\":[]}") {
                                        var json = JSON.stringify(JSON.parse(data)["data"]).slice(0, 1).slice(0, -1)
                                        edit += json
                                    }
                                })
                            })

                        } catch {

                        }
                    }
                    else {
                        if (filesystem.existsSync("./users.json")) {
                            try {
                                var userjson = JSON.parse(filesystem.readFileSync("./users.json", "utf8"))
                                var objectKeys = Object.keys(userjson)

                                for (var i = 0; i < objectKeys.length; i++) {
                                    if (userjson[objectKeys[i].toString()] == username1) {
                                        if (username1 == req.body["usernames"][req.body["usernames"].length - 1]) {
                                            edit += "{\"requestedUsername\": \"" + username1 + "\", \"hasVerifiedBadge\": false, \"id\": " + objectKeys[i] + ", \"name\":\"" + username1 + "\", \"displayName\": \"" + username1 + "\" }"
                                        }
                                        else {
                                            edit += "{\"requestedUsername\": \"" + username1 + "\", \"hasVerifiedBadge\": false, \"id\": " + objectKeys[i] + ", \"name\":\"" + username1 + "\", \"displayName\": \"" + username1 + "\" }, "
                                        }
                                    }
                                }

                                userjson = null
                            } catch {

                            }
                        }
                        else {

                        }
                    }
                }
            }
        })
    }
    res.status(200).send("{\"data\":[" + edit + "]}")
})
app.post("/v1/users", (req, res) => {
    var edit = ""
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (req.body["userIds"] != undefined) {
        req.body["userIds"].forEach((id) => {
            if (typeof (id) == "number") {
                if (id == userId) {

                    if (id == req.body["userIds"][req.body["userIds"].length - 1]) {
                        edit += "{\"hasVerifiedBadge\": false, \"id\": " + id + ", \"name\":\"" + username + "\", \"displayName\": \"" + username + "\" }"
                    }
                    else {
                        edit += "{\"hasVerifiedBadge\": false, \"id\": " + id + ", \"name\":\"" + username + "\", \"displayName\": \"" + username + "\" }, "
                    }
                }
                else {
                    if (joining) {
                        try {
                            var options = {
                                host: ip,
                                port: 80,
                                path: "/users/" + id,
                                method: "GET"
                            }

                            http.get(options, (res1) => {
                                res1.setEncoding("utf-8")
                                var data = ""
                                res1.on("data", (chunk) => {
                                    data += chunk
                                })
                                res1.on("end", () => {
                                    if (data != "{\"data\":[]}") {
                                        var json = JSON.stringify(JSON.parse(data)["data"]).slice(0, 1).slice(0, -1)
                                        edit += json
                                    }
                                })
                            })

                        } catch {

                        }
                    }
                    else {
                        if (id < 0) {
                            if (id == req.body["userIds"][req.body["userIds"].length - 1]) {
                                edit += "{\"hasVerifiedBadge\": false, \"id\": " + id + ", \"name\":\"Player" + Math.abs(id) + "\", \"displayName\": \"Player" + Math.abs(id) + "\" }"
                            }
                            else {
                                edit += "{\"hasVerifiedBadge\": false, \"id\": " + id + ", \"name\":\"Player" + Math.abs(id) + "\", \"displayName\": \"Player" + Math.abs(id) + "\" }, "
                            }
                        }
                        else {
                            if (filesystem.existsSync("./users.json")) {
                                try {
                                    var userjson = JSON.parse(filesystem.readFileSync("./users.json", "utf8"))

                                    if (userjson[id.toString()] != undefined) {
                                        if (id == req.body["userIds"][req.body["userIds"].length - 1]) {
                                            edit += "{\"hasVerifiedBadge\": false, \"id\": " + id + ", \"name\":\"" + userjson[id] + "\", \"displayName\": \"" + userjson[id] + "\" }"
                                        }
                                        else {
                                            edit += "{\"hasVerifiedBadge\": false, \"id\": " + id + ", \"name\":\"" + userjson[id] + "\", \"displayName\": \"" + userjson[id] + "\" }, "
                                        }
                                    }
                                    else {

                                    }
                                    userjson = null
                                } catch {

                                }
                            }
                            else {

                            }
                        }
                    }
                }
            }
        })
    }
    res.status(200).send("{\"data\":[" + edit + "]}")
})

app.get("/users/get-by-username", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (req.query.username == username) {
        res.status(200).send("{ \"Id\": " + userId + ", \"Username\":\"" + username + "\",\"AvatarUri\":null, \"AvatarFinal\":false, \"IsOnline\":true }")
    }
    else {
        if (joining) {
            try {
                var options = {
                    host: ip,
                    port: 80,
                    path: "/users/get-by-username?username=" + req.query.username,
                    method: "GET"
                }

                http.get(options, (res1) => {
                    res1.setEncoding("utf-8")
                    var data = ""
                    res1.on("data", (chunk) => {
                        data += chunk
                    })
                    res1.on("end", () => {
                        res.status(res1.statusCode).send(data)
                    })
                })

            } catch {
                res.status(500).end()
            }
        }
        else {
            if (filesystem.existsSync("./users.json")) {
                try {
                    var userjson = JSON.parse(filesystem.readFileSync("./users.json", "utf8"))
                    var objectKeys = Object.keys(userjson)

                    for (var i = 0; i < objectKeys.length; i++) {
                        if (userjson[objectKeys[i].toString()] == req.query.username) {
                            res.status(200).send("{ \"Id\": " + objectKeys[i] + ", \"Username\":\"" + req.query.username + "\",\"AvatarUri\":null, \"AvatarFinal\":false, \"IsOnline\":true }")
                            return
                        }
                    }
                    res.status(200).send("{}")
                    userjson = null
                } catch {
                    res.status(200).send("{}")
                }
            }
            else {
                res.status(200).send("{}")
            }
        }
    }
})

app.get("/product-experimentation-platform/v1/projects/1/layers/PlayerApp.Login/values", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (req.query.parameters == "CrossDeviceButtonText") {
        res.status(200).send("{\"CrossDeviceButtonText\":null}")
    }
    else {
        res.status(200).send("{}")
    }
})

app.get("/product-experimentation-platform/v1/projects/1/layers/PlayerApp.CrossDeviceLogin.DisplayCode/values", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (req.query.parameters == "alt_title,alt_instruction,alt_mobile_instruction,alt_desktop_instruction") {
        res.status(200).send("{\"alt_title\":null,\"alt_instruction\":null,\"alt_mobile_instruction\":null,\"alt_desktop_instruction\":null}")
    }
    else {
        res.status(200).send("{}")
    }
})

app.get("/login/forgot-password-or-username", (_, res) => {
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("<pre>just type in a password and press enter, it's that simple to login...</pre>")
})
app.get("/users/account-info", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{ \"UserId\": " + userId + ", \"Username\": \"" + username + "\",\"HasPasswordSet\": true, \"Email\": {\"Value\": \"r*****@fakerebloxemail.com\", \"IsVerified\": true }, \"AgeBracket\": 0, \"Roles\": [], \"MembershipType\": 0, \"RobuxBalance\": " + robux + ", \"CountryCode\": \"US\"}")
})

app.get("/v1/email", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"emailAddress\": \"r*****@fakerebloxemail.com\", \"verified\": true, \"canBypassPasswordForEmailUpdate\": true}")
})

app.get("/v1/themes/User/:id", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"themeType\": \"Light\"}")
})

app.get("/v2/stream-notifications/unread-count", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"unreadNotifications\": 0, \"statusMessage\": null}")
})

app.get("/v1/user/:id/is-admin-developer-console-enabled", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).json({ "isAdminDeveloperConsoleEnabled": false })
})
app.get("/users/:userid/canmanage/:placeid", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (forceCanManageTrue) {
        res.send("{ \"Success\": true, \"CanManage\": true }")
    }
    else {
        if (filesystem.existsSync("./games.json")) {
            var json = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

            if (json.length > 0) {
                var canManage = false
                for (var i = 0; i < json.length; i++) {
                    if (json[i]["rootPlaceId"] == req.params.placeid && json[i]["creatorTargetId"] == userId) {
                        canManage = true
                        break
                    }
                }
                res.send("{ \"Success\": true, \"CanManage\": " + canManage + " }")
            }
            else {
                res.send("{ \"Success\": true, \"CanManage\": false }")
            }
        } else {
            res.send("{ \"Success\": true, \"CanManage\": true }")
        }
    }
})

function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

app.post("/moderation/v2/filtertext", async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    if (filesystem.existsSync("./filter.txt") && enableTextFilter == true) {
        var filteredtext = ""
        const stream = filesystem.createReadStream("./filter.txt")

        const rl = readline.createInterface({
            input: stream,
            crlfDelay: Infinity
        })

        for await (const line of rl) {
            if (line.startsWith("--") == false && line != "") {
                if (line.endsWith("/ns") && line.endsWith("\\/ns") == false) {
                    if (line.startsWith("*") && line.endsWith("*/ns") && line.length > 4) {
                        if (req.body["text"].toLowerCase().includes(line.slice(1, line.length - 4).toLowerCase())) {
                            var filteredword = ""
                            for (var i = 1; i < line.length - 4; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp(escapeRegExp(line.slice(1, line.length - 4)), "gi"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp(escapeRegExp(line.slice(1, line.length - 4)), "gi"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line.startsWith("*") && line.endsWith("*/ns") == false && line.length > 4) {
                        if (req.body["text"].toLowerCase().endsWith(line.slice(1, line.length - 3).toLowerCase())) {
                            var filteredword = ""
                            for (var i = 1; i < line.length - 3; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp(escapeRegExp(line.slice(1, line.length - 3)) + "$", "gi"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp(escapeRegExp(line.slice(1, line.length - 3)) + '$', "gi"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line.startsWith("*") == false && line.endsWith("*/ns") && line.length > 4) {
                        if (req.body["text"].toLowerCase().startsWith(line.slice(0, line.length - 4).toLowerCase())) {
                            var filteredword = ""
                            for (var i = 0; i < line.length - 4; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp('^' + escapeRegExp(line.slice(0, line.length - 4)), "gi"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp('^' + escapeRegExp(line.slice(0, line.length - 4)), "gi"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line == "*/ns") {
                        var filteredword = ""
                        if (typeof (req.body["text"]) == "string") {
                            for (var i = 0; i < req.body["text"].length; i++) {
                                filteredword += "#"
                            }
                        }
                        else {
                            res.status(400).end()
                            return
                        }

                        filteredtext = filteredword
                        break
                    }
                    else {
                        if (req.body["text"].toLowerCase() == line.toLowerCase().slice(0, line.length - 3)) {
                            var filteredword = ""
                            for (var i = 0; i < line.length - 3; i++) {
                                filteredword += "#"
                            }

                            filteredtext = filteredword
                            break
                        }
                    }
                }
                else {
                    if (line.startsWith("*") && line.endsWith("*") && line.length > 1) {
                        if (req.body["text"].includes(line.slice(1, line.length - 1))) {
                            var filteredword = ""
                            for (var i = 1; i < line.length - 1; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp(escapeRegExp(line.slice(1, line.length - 1)), "g"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp(escapeRegExp(line.slice(1, line.length - 1)), "g"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line.startsWith("*") && line.endsWith("*") == false && line.length > 1) {
                        if (req.body["text"].endsWith(line.slice(1, line.length))) {
                            var filteredword = ""
                            for (var i = 1; i < line.length; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp(escapeRegExp(line.slice(1, line.length)) + '$', "g"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp(escapeRegExp(line.slice(1, line.length)) + "$", "g"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line.startsWith("*") == false && line.endsWith("*") && line.length > 1) {
                        if (req.body["text"].startsWith(line.slice(0, line.length - 1))) {
                            var filteredword = ""
                            for (var i = 0; i < line.length - 1; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp('^' + escapeRegExp(line.slice(0, line.length - 1)), "g"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp('^' + escapeRegExp(line.slice(0, line.length - 1)), "g"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line == "*") {
                        var filteredword = ""
                        if (typeof (req.body["text"]) == "string") {
                            for (var i = 0; i < req.body["text"].length; i++) {
                                filteredword += "#"
                            }
                        }
                        else {
                            res.status(400).end()
                            return
                        }

                        filteredtext = filteredword
                        break
                    }
                    else {
                        if (req.body["text"] == line) {
                            var filteredword = ""
                            for (var i = 0; i < line.length; i++) {
                                filteredword += "#"
                            }

                            filteredtext = filteredword
                            break
                        }
                    }
                }
            }
        }
        stream.destroy()
        rl.close()

        if (filteredtext != "") {
            res.status(200).json({ success: true, message: filteredtext, data: { AgeUnder13: filteredtext, Age13OrOver: filteredtext } })
        }
        else {
            res.status(200).json({ success: true, message: req.body["text"], data: { AgeUnder13: req.body["text"], Age13OrOver: req.body["text"] } })
        }
    }
    else {
        res.status(200).json({ success: true, message: req.body["text"], data: { AgeUnder13: req.body["text"], Age13OrOver: req.body["text"] } })
    }
})

app.post("/moderation/filtertext/", async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    if (filesystem.existsSync("./filter.txt") && enableTextFilter == true) {
        var filteredtext = ""
        const stream = filesystem.createReadStream("./filter.txt")

        const rl = readline.createInterface({
            input: stream,
            crlfDelay: Infinity
        })

        for await (const line of rl) {
            if (line.startsWith("--") == false && line != "") {
                if (line.endsWith("/ns") && line.endsWith("\\/ns") == false) {
                    if (line.startsWith("*") && line.endsWith("*/ns") && line.length > 4) {
                        if (req.body["text"].toLowerCase().includes(line.slice(1, line.length - 4).toLowerCase())) {
                            var filteredword = ""
                            for (var i = 1; i < line.length - 4; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp(escapeRegExp(line.slice(1, line.length - 4)), "gi"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp(escapeRegExp(line.slice(1, line.length - 4)), "gi"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line.startsWith("*") && line.endsWith("*/ns") == false && line.length > 4) {
                        if (req.body["text"].toLowerCase().endsWith(line.slice(1, line.length - 3).toLowerCase())) {
                            var filteredword = ""
                            for (var i = 1; i < line.length - 3; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp(escapeRegExp(line.slice(1, line.length - 3)) + "$", "gi"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp(escapeRegExp(line.slice(1, line.length - 3)) + '$', "gi"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line.startsWith("*") == false && line.endsWith("*/ns") && line.length > 4) {
                        if (req.body["text"].toLowerCase().startsWith(line.slice(0, line.length - 4).toLowerCase())) {
                            var filteredword = ""
                            for (var i = 0; i < line.length - 4; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp('^' + escapeRegExp(line.slice(0, line.length - 4)), "gi"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp('^' + escapeRegExp(line.slice(0, line.length - 4)), "gi"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line == "*/ns") {
                        var filteredword = ""
                        if (typeof (req.body["text"]) == "string") {
                            for (var i = 0; i < req.body["text"].length; i++) {
                                filteredword += "#"
                            }
                        }
                        else {
                            res.status(400).end()
                            return
                        }

                        filteredtext = filteredword
                        break
                    }
                    else {
                        if (req.body["text"].toLowerCase() == line.toLowerCase().slice(0, line.length - 3)) {
                            var filteredword = ""
                            for (var i = 0; i < line.length - 3; i++) {
                                filteredword += "#"
                            }

                            filteredtext = filteredword
                            break
                        }
                    }
                }
                else {
                    if (line.startsWith("*") && line.endsWith("*") && line.length > 1) {
                        if (req.body["text"].includes(line.slice(1, line.length - 1))) {
                            var filteredword = ""
                            for (var i = 1; i < line.length - 1; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp(escapeRegExp(line.slice(1, line.length - 1)), "g"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp(escapeRegExp(line.slice(1, line.length - 1)), "g"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line.startsWith("*") && line.endsWith("*") == false && line.length > 1) {
                        if (req.body["text"].endsWith(line.slice(1, line.length))) {
                            var filteredword = ""
                            for (var i = 1; i < line.length; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp(escapeRegExp(line.slice(1, line.length)) + '$', "g"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp(escapeRegExp(line.slice(1, line.length)) + "$", "g"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line.startsWith("*") == false && line.endsWith("*") && line.length > 1) {
                        if (req.body["text"].startsWith(line.slice(0, line.length - 1))) {
                            var filteredword = ""
                            for (var i = 0; i < line.length - 1; i++) {
                                filteredword += "#"
                            }

                            if (filteredtext != "") {
                                filteredtext = filteredtext.replace(new RegExp('^' + escapeRegExp(line.slice(0, line.length - 1)), "g"), filteredword)
                            }
                            else {
                                filteredtext = req.body["text"].replace(new RegExp('^' + escapeRegExp(line.slice(0, line.length - 1)), "g"), filteredword).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")
                            }
                            continue
                        }
                    }
                    else if (line == "*") {
                        var filteredword = ""
                        if (typeof (req.body["text"]) == "string") {
                            for (var i = 0; i < req.body["text"].length; i++) {
                                filteredword += "#"
                            }
                        }
                        else {
                            res.status(400).end()
                            return
                        }

                        filteredtext = filteredword
                        break
                    }
                    else {
                        if (req.body["text"] == line) {
                            var filteredword = ""
                            for (var i = 0; i < line.length; i++) {
                                filteredword += "#"
                            }

                            filteredtext = filteredword
                            break
                        }
                    }
                }
            }
        }
        stream.destroy()
        rl.close()

        if (filteredtext != "") {
            res.status(200).json({ success: true, data: { white: filteredtext, black: filteredtext } })
        }
        else {
            res.status(200).json({ success: true, data: { white: req.body["text"], black: req.body["text"] } })
        }
    }
    else {
        res.status(200).json({ success: true, data: { white: req.body["text"], black: req.body["text"] } })
    }
})

app.get("/game/players/:id", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    res.status(200).send("{\"ChatFilter\": \"blacklist\"}")
})

app.post("/v2.0/Refresh", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    res.status(200).json({ status: 1, error: null, message: "Success" })
})

app.post("/v2/CreateOrUpdate/", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    res.status(200).json({ status: "success" })
})

app.post("/v1/Close/", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    res.status(200).json({ status: "success" })
})

app.get("/users/:userid/groups", (_, res) => {
    res.status(200).send("[]") //STUB
})

app.get("/groups/:groupid/enemies", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"Groups\": [], \"FinalPage\": true}")
})

app.get("/groups/:groupid/allies", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"Groups\": [], \"FinalPage\": true}")
})

app.get("/v0/users/:userid/groups", (_, res) => {
    res.status(200).send("[]") //STUB
})

app.get("/users/friends", (_, res) => {
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("<pre>*insert friends page here*</pre>")
})
app.get("/users/:id", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (isNumeric(req.params.id)) {
        if (req.params.id == userId) {
            res.status(200).json({ Id: userId, Username: username, AvatarUri: null, AvatarFinal: false, IsOnline: true })
        }
        else {
            if (joining) {
                try {
                    var options = {
                        host: ip,
                        port: 80,
                        path: "/users/" + req.params.id,
                        method: "GET"
                    }

                    http.get(options, (res1) => {
                        res1.setEncoding("utf-8")
                        var data = ""
                        res1.on("data", (chunk) => {
                            data += chunk
                        })
                        res1.on("end", () => {
                            res.status(res1.statusCode).send(data)
                        })
                    })

                } catch {
                    res.status(500).end()
                }
            }
            else {
                if (filesystem.existsSync("./users.json")) {
                    try {
                        var userjson = JSON.parse(filesystem.readFileSync("./users.json", "utf8"))

                        if (userjson[req.params.id.toString()] != undefined) {
                            res.status(200).json({ Id: req.params.id, Username: userjson[req.params.id], AvatarUri: null, AvatarFinal: false, IsOnline: true })
                        }
                        else {
                            res.status(200).send("{}")
                        }
                        userjson = null
                    } catch {
                        res.status(200).send("{}")
                    }
                }
                else {
                    res.status(200).send("{}")
                }
            }
        }
    }
    else {
        res.status(400).end()
    }
})

app.get("/users/:id/friends", async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/users/" + req.params.id + "/friends",
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var friendsExistsList = []
        var result = []
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else {
                        if (line.startsWith("<Friendship")) {
                            if (line.includes("Receiver=" + req.params.id + " ") || line.includes("Sender=" + req.params.id + ">")) {
                                var matchvalue = new RegExp("<Friendship Receiver\=(.*?) Sender\=(.*?)>")
                                var matches = matchvalue.exec(line)
                                if (matches != null && matches.length > 0) {
                                    if (isNumeric(matches[1]) && isNumeric(matches[2])) {
                                        if (matches[1] == req.params.id) {
                                            if (friendsExistsList.includes((matches[2])) == false) {
                                                friendsExistsList.push(matches[2])
                                            }
                                        }
                                        else {
                                            if (friendsExistsList.includes((matches[1])) == false) {
                                                friendsExistsList.push(matches[1])
                                            }
                                        }
                                    }
                                }

                            }
                        }
                        else if (line.startsWith("<PlayerInformation")) {
                            var matchvalue2 = new RegExp("<PlayerInformation UserId\=(.*?) Username\=(.*?)>")
                            var match2 = matchvalue2.exec(line)

                            if (match2 != null && match2.length > 0) {
                                if (isNumeric(match2[1])) {
                                    if (friendsExistsList.includes(match2[1])) {
                                        result.push({ Id: parseInt(match2[1]), Username: match2[2] })
                                    }
                                }
                            }
                        }
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (req.query.page == 1) {
                        res.status(200).json(result)
                    }
                    else {
                        res.status(200).send("[]")
                    }
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("[]")
            }
        }
        else {
            res.status(200).send("[]")
        }
    }
})

app.get("/IDE/Toolbox/Items", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.send("{\"TotalResults\":0,\"Results\":[]}")
})

function updatedDateSort(a, b) {
    return parseISOString(b.updated).getTime() - parseISOString(a.updated).getTime();
}

function dateSort(a, b) {
    return parseISOString(a.created).getTime() - parseISOString(b.created).getTime();
}

function reverseDateSort(a, b) {
    return parseISOString(b.created).getTime() - parseISOString(a.created).getTime();
}

function compareStrings(a, b) {
    return (a < b) ? -1 : (a > b) ? 1 : 0;
}
app.get("/v1/search/universes", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (req.query.q.includes(' ')) {
        var splitted = req.query.q.split(' ')
        var ogwithoutcreator = req.query.q.slice(0, req.query.q.length - splitted[splitted.length - 1].length).trim()
        if (splitted[splitted.length - 1] == "creator:Team" || (splitted[0] == "creator:Team" && splitted[1].startsWith("archived:"))) {
            res.send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
        }
        else {
            if (filesystem.existsSync("./games.json")) {
                var data = []

                var json = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

                if (req.query.sort == "GameCreated") {
                    json.sort(dateSort)
                }
                else if (req.query.sort == "-GameCreated") {
                    json.sort(reverseDateSort)
                }
                else if (req.query.sort == "-LastUpdated") {
                    json.sort(updatedDateSort)
                }
                else if (req.query.sort == "GameName") {
                    json.sort(function (a, b) {
                        return compareStrings(a.name, b.name)
                    })
                }

                if (json.length > 0) {
                    json.forEach((game) => {
                        if ((game["name"].toLowerCase().includes(ogwithoutcreator.toLowerCase()) || ((splitted[1].split(':')[1] != undefined ? splitted[1].split(':')[1].toLowerCase() : "") == game["isArchived"].toString() && splitted.length == 2)) && game["creatorTargetId"] == userId) {
                            data.push({ id: game["id"], name: game["name"], description: game["description"], isArchived: game["isArchived"], rootPlaceId: game["rootPlaceId"], isActive: game["isActive"], privacyType: game["privacyType"], creatorType: game["creatorType"], creatorTargetId: game["creatorTargetId"], creatorName: game["creatorName"], created: game["created"], updated: game["updated"] })
                        }
                    })
                    res.status(200).json({ previousPageCursor: null, nextPageCursor: null, data: data })
                }
                else {
                    res.send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
                }
            }
            else {
                res.send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
            }
        }
    }
    else {
        if (req.query.q == "creator:Team") {
            res.send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
        }
        else {
            if (filesystem.existsSync("./games.json")) {
                var data = []

                var json = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

                if (req.query.sort == "GameCreated") {
                    json.sort(dateSort)
                }
                else if (req.query.sort == "-GameCreated") {
                    json.sort(reverseDateSort)
                }
                else if (req.query.sort == "-LastUpdated") {
                    json.sort(updatedDateSort)
                }
                else if (req.query.sort == "GameName") {
                    json.sort(function (a, b) {
                        return compareStrings(a.name, b.name)
                    })
                }

                if (json.length > 0) {
                    json.forEach((game) => {
                        if (game["creatorTargetId"] == userId) {
                            data.push({ id: game["id"], name: game["name"], description: game["description"], isArchived: game["isArchived"], rootPlaceId: game["rootPlaceId"], isActive: game["isActive"], privacyType: game["privacyType"], creatorType: game["creatorType"], creatorTargetId: game["creatorTargetId"], creatorName: game["creatorName"], created: game["created"], updated: game["updated"] })
                        }
                    })
                    res.status(200).json({ previousPageCursor: null, nextPageCursor: null, data: data })
                }
                else {
                    res.send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
                }
            }
            else {
                res.send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
            }
        }
    }
})

app.get("/v1/user/universes", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (filesystem.existsSync("./games.json")) {
        var data = []

        var json = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

        if (req.query.sortOrder == "Desc") {
            json.sort(dateSort)
        }
        else if (req.query.sort == "Asce") {
            json.sort(reverseDateSort)
        }

        if (json.length > 0) {
            json.forEach((game) => {
                if (game["creatorTargetId"] == userId) {
                    data.push({ id: game["id"], name: game["name"], description: game["description"], isArchived: game["isArchived"], rootPlaceId: game["rootPlaceId"], isActive: game["isActive"], privacyType: game["privacyType"], creatorType: game["creatorType"], creatorTargetId: game["creatorTargetId"], creatorName: game["creatorName"], created: game["created"], updated: game["updated"] })
                }
            })
            res.status(200).json({ previousPageCursor: null, nextPageCursor: null, data: data })
        }
        else {
            res.send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
        }
    }
    else {
        res.send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
    }
})

app.get("/v1/user/teamcreate/memberships", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}") //STUB
})
app.get("/v2/auth/metadata", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"cookieLawNoticeTimeout\": 20000}")
})

app.get("/universes/get-universe-places", (req, res) => {
    var templates = filesystem.existsSync("./gametemplates.json") ? ("[" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]") : "[]"
    var templatesjson = JSON.parse(templates)
    var gamesjson = filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]"
    var gamesparsed = JSON.parse(gamesjson)

    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (gamesparsed.length > 0) {
        for (var i = 0; i < gamesparsed.length; i++) {
            if (gamesparsed[i]["id"] == req.query.universeId) {
                res.status(200).json({ FinalPage: true, RootPlace: gamesparsed[i]["rootPlaceId"], Places: [{ PlaceId: gamesparsed[i]["rootPlaceId"], Name: gamesparsed[i]["name"] }], PageSize: 50 })
                return
            }
        }
    }
    if (templatesjson.length > 0) {
        for (var i = 0; i < templatesjson.length; i++) {
            if (templatesjson[i]["universe"]["id"] == req.query.universeId) {
                res.status(200).json({ FinalPage: true, RootPlace: templatesjson[i]["universe"]["rootPlaceId"], Places: [{ PlaceId: templatesjson[i]["universe"]["rootPlaceId"], Name: templatesjson[i]["universe"]["name"] }], PageSize: 50 })
                return
            }
        }
    }
    res.status(200).send("{\"FinalPage\": true, \"RootPlace\": 1818, \"Places\":[{\"PlaceId\":1818, \"Name\":\"ReLive Place\"}], \"PageSize\":50}")
})

app.get("/v1/universes/:id/places", (req, res) => {
    var templates = filesystem.existsSync("./gametemplates.json") ? ("[" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]") : "[]"
    var templatesjson = JSON.parse(templates)
    var gamesjson = filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]"
    var gamesparsed = JSON.parse(gamesjson)

    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (isNumeric(req.params.id)) {
        if (gamesparsed.length > 0) {
            for (var i = 0; i < gamesparsed.length; i++) {
                if (gamesparsed[i]["id"] == req.params.id) {
                    res.status(200).json({ previousPageCursor: null, nextPageCursor: null, data: [{ id: gamesparsed[i]["rootPlaceId"], universeId: parseInt(req.params.id), name: gamesparsed[i]["name"], description: gamesparsed[i]["description"] }] })
                    return
                }
            }
        }
        if (templatesjson.length > 0) {
            for (var i = 0; i < templatesjson.length; i++) {
                if (templatesjson[i]["universe"]["id"] == req.params.id) {
                    res.status(200).json({ previousPageCursor: null, nextPageCursor: null, data: [{ id: templatesjson[i]["universe"]["rootPlaceId"], universeId: parseInt(req.params.id), name: templatesjson[i]["universe"]["name"], description: templatesjson[i]["universe"]["description"] }] })
                    return
                }
            }
        }
    }
    res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
})

app.get("/places/icons/json", (req, res) => {
    res.status(200).send("{\"ImageId\":" + req.query.placeId + "}") //STUB
})

app.get("/v1/games/multiget-place-details", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var splitted = req.query.placeIds.split(',')
    var edited = []

    var templatesjson = []
    var gamesjson = []
    if (filesystem.existsSync("./gametemplates.json")) templatesjson = JSON.parse("{\"data\":[" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]}");
    if (filesystem.existsSync("./games.json")) gamesjson = JSON.parse(filesystem.readFileSync("./games.json", "utf8"));
    if (typeof (req.query.placeIds) == "string") {
        splitted.forEach((id) => {
            var found = false
            var found1 = false
            if (templatesjson.length > 0) {
                if (templatesjson["data"].length > 0) {
                    templatesjson.forEach((template) => {
                        if (template["universe"]["rootPlaceId"] == id) {
                            found = true
                            edited.push({ placeId: id, name: template["universe"]["name"], description: template["universe"]["description"], sourceName: template["universe"]["name"], sourceDescription: template["universe"]["description"], url: "http://www.reblox.zip/" + id + "/" + template["universe"]["name"].replace(new RegExp(" ", "g"), "-"), builder: template["universe"]["creatorName"], builderId: template["universe"]["creatorTargetId"], hasVerifiedBadge: false, isPlayable: true, reasonProhibited: "None", universeId: template["universe"]["id"], universeRootPlaceId: id, price: 0, imageToken: "T_" + id + "_fb22" })
                            return
                        }
                    })
                    if (found == false) {
                        if (gamesjson.length > 0) {
                            gamesjson.forEach((template) => {
                                if (template["rootPlaceId"] == id) {
                                    found1 = true
                                    edited.push({ placeId: id, name: template["name"], description: template["description"], sourceName: template["name"], sourceDescription: template["description"], url: "http://www.reblox.zip/" + id + "/" + template["name"].replace(new RegExp(" ", "g"), "-"), builder: template["creatorName"], builderId: template["creatorTargetId"], hasVerifiedBadge: false, isPlayable: true, reasonProhibited: "None", universeId: template["id"], universeRootPlaceId: id, price: 0, imageToken: "T_" + id + "_fb22" })
                                    return
                                }
                            })
                            if (found1 == false) {
                                edited.push({ placeId: id, name: "ReLive Place", description: "A place that's on ReLive", sourceName: "ReLive Place", sourceDescription: "A place that's on ReLive", url: "http://www.reblox.zip/" + id + "/ReLive-Place", builder: username, builderId: userId, hasVerifiedBadge: false, isPlayable: true, reasonProhibited: "None", universeId: 2, universeRootPlaceId: id, price: 0, imageToken: "T_" + id + "_fb22" })
                            }
                        }
                    }
                }
            }
            else {
                if (gamesjson.length > 0) {
                    gamesjson.forEach((template) => {
                        if (template["rootPlaceId"] == id) {
                            found1 = true
                            edited.push({ placeId: id, name: template["name"], description: template["description"], sourceName: template["name"], sourceDescription: template["description"], url: "http://www.reblox.zip/" + id + "/" + template["name"].replace(new RegExp(" ", "g"), "-"), builder: template["creatorName"], builderId: template["creatorTargetId"], hasVerifiedBadge: false, isPlayable: true, reasonProhibited: "None", universeId: template["id"], universeRootPlaceId: id, price: 0, imageToken: "T_" + id + "_fb22" })
                            return
                        }
                    })
                    if (found1 == false) {
                        edited.push({ placeId: id, name: "ReLive Place", description: "A place that's on ReLive", sourceName: "ReLive Place", sourceDescription: "A place that's on ReLive", url: "http://www.reblox.zip/" + id + "/ReLive-Place", builder: username, builderId: userId, hasVerifiedBadge: false, isPlayable: true, reasonProhibited: "None", universeId: 2, universeRootPlaceId: id, price: 0, imageToken: "T_" + id + "_fb22" })
                    }
                }
            }
        })
    }

    res.status(200).json(edited)
})

app.get("/v2/universes/:id/permissions", (req, res) => {
    res.status(200).send("{\"data\":[]}")
})

app.get("/v1/users/avatar-headshot", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var valid = true
    var result = ""
    if (typeof (req.query.userIds) == "string") {
        const splitorstring = (req.query.userIds.includes(",") ? req.query.userIds.split(',') : req.query.userIds)
        if (typeof (splitorstring) == "string") {
            if (parseInt(splitorstring) > 0) {
                if (isNumeric(splitorstring) == false) {
                    valid = false
                }

                result += "{\"targetId\": " + splitorstring + ", \"state\": \"Completed\", \"imageUrl\": \"http://www.reblox.zip/headshot-thumbnail/image?userId=" + splitorstring + "\", \"version\": \"TN3\"},"
            }
            else {
                valid = false
            }
        }
        else {
            splitorstring.forEach((id) => {
                if (isNumeric(id) == false) {
                    valid = false
                    return
                }

                result += "{\"targetId\": " + splitorstring + ", \"state\": \"Completed\", \"imageUrl\": \"http://www.reblox.zip/headshot-thumbnail/image?userId=" + splitorstring + "\", \"version\": \"TN3\"},"
            })
        }


        if (valid == false) {
            res.status(400).send("{\"errors\": [{\"code\": 8, \"message\": \"The universe IDs specified are invalid.\"}]}")
            return
        }

        if (result.length > 0) {
            res.status(200).send("{\"data\": [" + result.slice(0, result.length - 1) + "]}")
        }
        else {
            res.status(200).send("{\"data\": []}")
        }
    }
    else {
        if (req.query.userIds != undefined) {
            req.query.userIds.forEach((id) => {
                if (isNumeric(id) == false) {
                    valid = false
                    return
                }

                result += "{\"targetId\": " + splitorstring + ", \"state\": \"Completed\", \"imageUrl\": \"http://www.reblox.zip/headshot-thumbnail/image?userId=" + splitorstring + "\", \"version\": \"TN3\"},"
            })
            if (valid == false) {
                res.status(400).send("{\"errors\": [{\"code\": 8, \"message\": \"The universe IDs specified are invalid.\"}]}")
                return
            }

            if (result.length > 0) {
                res.status(200).send("{\"data\": [" + result.slice(0, result.length - 1) + "]}")
            }
            else {
                res.status(200).send("{\"data\": []}")
            }
        }
        else {
            res.status(400).send("{\"errors\": [{\"code\": 8, \"message\": \"The universe IDs specified are invalid.\"}]}")
        }
    }
})

app.get("/v1/users/search", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var result = []
    if (filesystem.existsSync("./users.json")) {
        try {
            var userjson = JSON.parse(filesystem.readFileSync("./users.json", "utf8"))
            var objectKeys = Object.keys(userjson)

            for (var i = 0; i < objectKeys.length; i++) {
                if (userjson[objectKeys[i].toString()].toLowerCase().startsWith(req.query.keyword.toLowerCase())) {
                    result.push({ previousUsernames: [], hasVerifiedBadge: false, id: parseInt(objectKeys[i]), name: userjson[objectKeys[i].toString()], displayName: userjson[objectKeys[i].toString()] })
                }
            }
            userjson = null
        } catch {
            //ignore
        }
    }
    if (username.toLowerCase().startsWith(req.query.keyword.toLowerCase())) {
        result.push({ previousUsernames: [], hasVerifiedBadge: false, id: userId, name: username, displayName: username })
    }

    res.status(200).json({ previousPageCursor: null, nextPageCursor: null, data: result })
})

app.get("/v1/users/:id/friends/statuses", async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (isNumeric(req.params.id) == true) {
        var verified = false
        var friendsarray = req.query.userIds.includes(",") ? req.query.userIds.split(",") : req.query.userIds
        var friendsExistsList = []
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else {
                        if (line.startsWith("<Friendship")) {
                            //I know this is not optimized, but whatever, too lazy to rewrite the entire thing.
                            if (typeof (friendsarray) == "string" || typeof (friendsarray) == "number") {
                                if (line == "<Friendship Receiver=" + req.params.id + " Sender=" + friendsarray + ">" || line == "<Friendship Receiver=" + friendsarray + " Sender=" + req.params.id + ">") {
                                    if (friendsExistsList.includes({ id: parseInt(friendsarray), status: "Friends" }) == false) {
                                        friendsExistsList.push({ id: parseInt(friendsarray), status: "Friends" })
                                    }
                                }
                            }
                            else {
                                for (var i = 0; i < friendsarray.length; i++) {
                                    if (line == "<Friendship Receiver=" + req.params.id + " Sender=" + friendsarray[i] + ">" || line == "<Friendship Receiver=" + friendsarray[i] + " Sender=" + req.params.id + ">\r\n") {
                                        if (friendsExistsList.includes({ id: parseInt(friendsarray[i]), status: "Friends" }) == false) {
                                            friendsExistsList.push({ id: parseInt(friendsarray[i]), status: "Friends" })
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                if (typeof (friendsarray) == "string" || typeof (friendsarray) == "number") {
                    if (friendsExistsList.includes({ id: parseInt(friendsarray), status: "Friends" }) == false) {
                        friendsExistsList.push({ id: parseInt(friendsarray), status: "NotFriends" })
                    }
                }
                else {
                    for (var i = 0; i < friendsarray.length; i++) {
                        if (friendsExistsList.includes({ id: parseInt(friendsarray[i]), status: "Friends" }) == false) {
                            friendsExistsList.push({ id: parseInt(friendsarray[i]), status: "NotFriends" })
                        }
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    res.status(200).send("{\"data\": " + JSON.stringify(friendsExistsList) + "}")
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("")
            }
        }
        else {
            res.status(200).send("")
        }
    }
    else {
        res.status(404).send("{\"errors\":[{\"code\": 1, \"message\": \"The target user is invalid or does not exist.\", \"userFacingMessage\": \"Something went wrong.\"}]}")
    }
})

app.get("/v1/users/:id", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (isNumeric(req.params.id)) {
        if (req.params.id == userId) {
            res.status(200).json({ description: "stub description", created: "2006-02-27T21:06:40.3Z", isBanned: false, externalAppDisplayName: null, hasVerifiedBadge: false, id: userId, name: username, displayName: username })
        }
        else {
            if (joining) {
                try {
                    var options = {
                        host: ip,
                        port: 80,
                        path: "/users/" + req.params.id,
                        method: "GET"
                    }

                    http.get(options, (res1) => {
                        res1.setEncoding("utf-8")
                        var data = ""
                        res1.on("data", (chunk) => {
                            data += chunk
                        })
                        res1.on("end", () => {
                            res.status(res1.statusCode).send(data)
                        })
                    })

                } catch {
                    res.status(500).end()
                }
            }
            else {
                if (filesystem.existsSync("./users.json")) {
                    try {
                        var userjson = JSON.parse(filesystem.readFileSync("./users.json", "utf8"))

                        if (userjson[req.params.id.toString()] != undefined) {
                            res.status(200).json({ description: "stub description", created: "2006-02-27T21:06:40.3Z", isBanned: false, externalAppDisplayName: null, hasVerifiedBadge: false, id: req.params.id, name: userjson[req.params.id], displayName: userjson[req.params.id] })
                        }
                        else {
                            res.status(404).send("{\"errors\":[{\"code\": 3, \"message\": \"The user id is invalid.\"}]}")
                        }
                        userjson = null
                    } catch {
                        res.status(404).send("{\"errors\":[{\"code\": 3, \"message\": \"The user id is invalid.\"}]}")
                    }
                }
                else {
                    res.status(404).send("{\"errors\":[{\"code\": 3, \"message\": \"The user id is invalid.\"}]}")
                }
            }
        }
    }
    else {
        res.status(400).end()
    }
})

app.get("/incoming-items/counts", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"unreadMessageCount\": 0, \"friendRequestsCount\": 0}")
})

app.get("/info/terms", (_, res) => {
    res.status(200).send("<pre>*insert tos here*</pre>")
})

app.get("/info/privacy", (_, res) => {
    res.status(200).send("<pre>*insert privacy policy here*</pre>")
})

app.get("/v1/users/:id/friends/online", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"data\": []}")
})

app.get("/v2/chat-settings", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"chatEnabled\": true, \"isActiveChatUser\": true, \"isConnectTabEnabled\": true}")
})

app.get("/v1/packages/assets/:id/highest-permission", (req, res) => {
    res.status(200).send("{\"assetId\": " + req.params.id + ", \"hasPermission\": true, \"action\": \"Own\", \"upToVersion\": 1}")
})

app.post("/ide/publish/uploadnewasset", (req, res) => {
    res.status(200).end()
})

app.post("/data/upload/json", async (req, res) => {
    var assetId = 1
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (filesystem.existsSync("./assets")) {
        var list = await filesystem.readdirSync("./assets")

        for (var i = 0; i < list.length; i++) {
            list[i] = list[i].replace(new RegExp("\.[^/.]+$"), "")
        }
        list.sort(function (a, b) { return a - b })
        for (var i = 0; i < list.length; i++) {
            if (list[i] == assetId) {
                assetId++
            }
        }
    }
    if (filesystem.existsSync("./uploads")) {
        var list = filesystem.readdirSync("./uploads")

        list.sort(function (a, b) { return a - b })

        for (var i = 0; i < list.length; i++) {
            if (list[i] == assetId) {
                assetId++
            }
        }
    }

    assetPackList.forEach((pathAsset) => {
        var list = filesystem.readdirSync(pathAsset)

        for (var i = 0; i < list.length; i++) {
            list[i] = list[i].replace(new RegExp("\.[^/.]+$"), "")
        }
        list.sort(function (a, b) { return a - b })
        for (var i = 0; i < list.length; i++) {
            if (list[i] == assetId) {
                assetId++
            }
        }
    })
    res.status(200).send("{\"Success\": true, \"BackingAssetId\": " + assetId + "}")
})

app.post("/universes/create-alias-v2", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{}")
})

app.get("/v1/products", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (filesystem.existsSync("./premiumsubscriptions.json")) {
        res.status(200).send(filesystem.readFileSync("./premiumsubscriptions.json"))
    }
    else {
        res.status(200).send("{\"products\":[]}")
    }
})

app.get("/v2/search/items/details", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"keyword\": null, \"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": []}")
})

app.get("/v2/recommendations/user-inventory", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"data\": []}")
})

app.get("/v2/get-unread-conversation-count", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"count\": 0}")
})

app.get("/v1/user/friend-requests/count", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"count\": 0}")
})

app.get("/v2/passwords/current-status", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"valid\": true}")
})

app.get("/alerts/alert-info", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"IsVisible\":false, \"Text\":\"Hi! This is the experimental in-app experience of 2022L on ReLive! lol\", \"LinkText\":\"\", \"LinkUrl\":\"\"}")
})

app.get("/user-agreements/v1/agreements-resolution/App", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("[]")
})

app.get("/account-security-service/v1/prompt-assignments", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("[{\"isGeneric\": false, \"promptType\": \"PROMPT_TYPE_PASSKEY_UPSELL\", \"metadata\": null}]")
})

app.get("/v1/users/:id/friends", async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/users/" + req.params.id + "/friends",
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var friendsExistsList = []
        var result = []
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else {
                        if (line.startsWith("<Friendship")) {
                            if (line.includes("Receiver=" + req.params.id + " ") || line.includes("Sender=" + req.params.id + ">")) {
                                var matchvalue = new RegExp("<Friendship Receiver\=(.*?) Sender\=(.*?)>")
                                var matches = matchvalue.exec(line)
                                if (matches != null && matches.length > 0) {
                                    if (isNumeric(matches[1]) && isNumeric(matches[2])) {
                                        if (matches[1] == req.params.id) {
                                            if (friendsExistsList.includes((matches[2])) == false) {
                                                friendsExistsList.push(matches[2])
                                            }
                                        }
                                        else {
                                            if (friendsExistsList.includes((matches[1])) == false) {
                                                friendsExistsList.push(matches[1])
                                            }
                                        }
                                    }
                                }

                            }
                        }
                        else if (line.startsWith("<PlayerInformation")) {
                            var matchvalue2 = new RegExp("<PlayerInformation UserId\=(.*?) Username\=(.*?)>")
                            var match2 = matchvalue2.exec(line)

                            if (match2 != null && match2.length > 0) {
                                if (isNumeric(match2[1])) {
                                    if (friendsExistsList.includes(match2[1])) {
                                        result.push({ id: parseInt(match2[1]), name: match2[2], displayName: match2[2] })
                                    }
                                }
                            }
                        }
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    res.status(200).json({ data: result })
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("{\"data\": []}")
            }
        }
        else {
            res.status(200).send("{\"data\": []}")
        }
    }
})

app.get("/v1/universes/:id/configuration/vip-servers", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"isEnabled\":true,\"price\":0,\"activeServersCount\":0,\"activeSubscriptionsCount\":0}")
})
app.get("/developerproducts/list", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"FinalPage\":true, \"DeveloperProducts\":[], \"PageSize\":0}")
})
app.get("/v1/resale-tax-rate", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"taxRate\":0.3, \"minimumFee\":1}")
})
app.get("/v2/universes/:id/places", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var games = filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]"
    var gamesjson = JSON.parse(games)

    if (gamesjson.length > 0) {
        var found = false
        gamesjson.forEach((game) => {
            if (game["id"] == req.params.id) {
                found = true
                res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"maxPlayerCount\": 50, \"socialSlotType\": \"Automatic\", \"customSocialSlotsCount\": 15, \"allowCopying\": false, \"currentSavedVersion\":1,\"isAllGenresAllowed\": null, \"allowedGearTypes\": null, \"created\": \"" + game["created"] + "\", \"updated\": \"" + game["updated"] + "\", \"id\": " + game["rootPlaceId"] + ", \"universeId\": " + req.params.id + ", \"name\": \"" + game["name"] + "\", \"description\": \"" + game["description"].replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") + "\", \"isRootPlace\": true}]}")
                return
            }
        })
        if (found == false) res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"maxPlayerCount\": 50, \"socialSlotType\": \"Automatic\", \"customSocialSlotsCount\": 15, \"allowCopying\": false, \"currentSavedVersion\":1,\"isAllGenresAllowed\": null, \"allowedGearTypes\": null, \"created\": \"2021-08-26T22:01:58.237Z\", \"updated\": \"2021-08-26T22:01:58.237Z\", \"id\": 1, \"universeId\": " + req.params.id + ", \"name\": \"ReLive Place\", \"description\": \"A place on ReLive\", \"isRootPlace\": true}]}")
    }
    else {
        res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"maxPlayerCount\": 50, \"socialSlotType\": \"Automatic\", \"customSocialSlotsCount\": 15, \"allowCopying\": false, \"currentSavedVersion\":1,\"isAllGenresAllowed\": null, \"allowedGearTypes\": null, \"created\": \"2021-08-26T22:01:58.237Z\", \"updated\": \"2021-08-26T22:01:58.237Z\", \"id\": 1, \"universeId\": " + req.params.id + ", \"name\": \"ReLIve Place\", \"description\": \"A place on ReLive\", \"isRootPlace\": true}]}")
    }
})
app.get("/v1/assets/:id/saved-versions", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var games = filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]"
    var gamesjson = JSON.parse(games)

    if (gamesjson.length > 0) {
        var found = false
        gamesjson.forEach((game) => {
            if (game["id"] == req.params.id) {
                found = true
                res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"Id\": 0, \"assetId\": " + req.params.id + ", \"assetVersionNumber\":1, \"creatorType\": \"User\", \"creatorTargetId\": " + game["creatorTargetId"] + ", \"creatingUniverseId\": null, \"created\": \"" + game["created"] + "\", \"isPublished\": true}]}")
                return
            }
        })
        if (found == false) res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"Id\": 0, \"assetId\": " + req.params.id + ", \"assetVersionNumber\":1, \"creatorType\": \"User\", \"creatorTargetId\": " + userId + ", \"creatingUniverseId\": null, \"created\": \"2021-08-26T22:01:58.237Z\", \"isPublished\": true}]}")
    }
    else {
        res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"Id\": 0, \"assetId\": " + req.params.id + ", \"assetVersionNumber\":1, \"creatorType\": \"User\", \"creatorTargetId\": " + userId + ", \"creatingUniverseId\": null, \"created\": \"2021-08-26T22:01:58.237Z\", \"isPublished\": true}]}")
    }
})

app.get("/v1/assets/:id/published-versions", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var games = filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]"
    var gamesjson = JSON.parse(games)

    if (gamesjson.length > 0) {
        var found = false
        gamesjson.forEach((game) => {
            if (game["id"] == req.params.id) {
                found = true
                res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"Id\": 0, \"assetId\": " + req.params.id + ", \"assetVersionNumber\":1, \"creatorType\": \"User\", \"creatorTargetId\": " + game["creatorTargetId"] + ", \"creatingUniverseId\": null, \"created\": \"" + game["created"] + "\", \"isPublished\": true, \"isEqualToCurrentPublishedVersion\": true}]}")
                return
            }
        })
        if (found == false) res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"Id\": 0, \"assetId\": " + req.params.id + ", \"assetVersionNumber\":1, \"creatorType\": \"User\", \"creatorTargetId\": " + userId + ", \"creatingUniverseId\": null, \"created\": \"2021-08-26T22:01:58.237Z\", \"isPublished\": true, \"isEqualToCurrentPublishedVersion\": true}]}")
    }
    else {
        res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"Id\": 0, \"assetId\": " + req.params.id + ", \"assetVersionNumber\":1, \"creatorType\": \"User\", \"creatorTargetId\": " + userId + ", \"creatingUniverseId\": null, \"created\": \"2021-08-26T22:01:58.237Z\", \"isPublished\": true, \"isEqualToCurrentPublishedVersion\": true}]}")
    }
})

app.get("/v2/assets/:id/versions", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var games = filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]"
    var gamesjson = JSON.parse(games)

    if (gamesjson.length > 0) {
        var found = false
        gamesjson.forEach((game) => {
            if (game["id"] == req.params.id) {
                found = true
                res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"Id\": 0, \"assetId\": " + req.params.id + ", \"assetVersionNumber\":1, \"creatorType\": \"User\", \"creatorTargetId\": " + game["creatorTargetId"] + ", \"creatingUniverseId\": null, \"created\": \"" + game["created"] + "\", \"isPublished\": true}]}")
                return
            }
        })
        if (found == false) res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"Id\": 0, \"assetId\": " + req.params.id + ", \"assetVersionNumber\":1, \"creatorType\": \"User\", \"creatorTargetId\": " + userId + ", \"creatingUniverseId\": null, \"created\": \"2021-08-26T22:01:58.237Z\", \"isPublished\": true}]}")
    }
    else {
        res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": [{\"Id\": 0, \"assetId\": " + req.params.id + ", \"assetVersionNumber\":1, \"creatorType\": \"User\", \"creatorTargetId\": " + userId + ", \"creatingUniverseId\": null, \"created\": \"2021-08-26T22:01:58.237Z\", \"isPublished\": true}]}")
    }
})

app.get("/Upgrades/Robux.aspx", (_, res) => {
    res.status(200).send("Roblox... IT'S FREE!")
})
app.get("/v1/universes/:id/badges", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": []}")
})

app.get("/v1/users/:id/currency", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"robux\": " + robux + "}")
})

app.get("/v1/user/currency", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"robux\": " + robux + "}")
})

app.get("/notificationstream/embedded", (_, res) => {
    res.status(200).send("no notifications for you!")
})

app.get("/v1/users/:id/outfits", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    res.status(200).send("{\"filteredCount\": 0, \"data\": []}")
})

app.get("/v1/my/friends/requests", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": []}")
})

app.get("/v1/universes/:id/symbolic-links", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
})

app.post("/v1/places/:id/symbolic-links", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
})

app.get("/universes/get-aliases", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"FinalPage\": true, \"Aliases\": [], \"PageSize\": 50}")
})

app.post("/product-experimentation-platform/v1/projects/:isthisid/values", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"projectId\": " + req.params.isthisid + ", \"version\": -1, \"publishedAt\": -1, \"layers\": { \"ClientTestBtidLayer\": {\"experimentName\": null, \"isAudienceSpecified\": false, \"isAudienceMember\": null, \"segment\": -1, \"experimentVariant\": \"da39a3e\", \"parameters\": {}, \"primaryUnit\": null, \"primaryUnitValue\": null, \"holdoutGroupExperimentName\": null }} }, \"userAgent\": \"" + req.headers["user-agent"] + "\", \"platformType\": \"Unknown\", \"platformTypeId\": 8 }")
})

app.get("/toolbox-service/v1/:type", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"totalResults\": 0, \"data\": []}")
})
app.post("/v2/login", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("roblox-machine-id", randomUUID())
    res.setHeader("set-cookie", ".ROBLOSECURITY=_|WARNING:-DO-NOT-SHARE-THIS.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items.|_" + jwt.sign({ "username": username, "userid": userId }, secretKey, { algorithm: "HS256" }) + "; domain=.reblox.zip; path=/; expires=Tue, 10 Mar 2889 07:28:00 GMT; samesite=lax")
    res.setHeader("strict-transport-security", "max-age=31536000")
    res.status(200).json({ user: { id: userId, name: username, displayName: username }, accountBlob: "", isBanned: false, recoveryEmail: null, shouldAutoLoginFromRecovery: null })
})

app.get("/studio-user-settings/plugin-permissions", (req, res) => {
    res.status(200).send("[]") //STUB
})

app.post("/sign-out/v1", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    res.status(200).send("{}")
})

app.post("/v2/logout", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    res.status(200).send("{}")
})

app.get("/universes/get-info", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    if (filesystem.existsSync("./gametemplates.json")) {
        var json = JSON.parse("[" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]")

        if (json.length > 0) {
            for (var i = 0; i < json.length; i++) {
                if (json[i]["universe"]["rootPlaceId"] == req.query.placeId || json[i]["universe"]["id"] == req.query.universeId) {
                    res.status(200).json({ Name: json[i]["universe"]["name"], Description: json[i]["universe"]["description"], RootPlace: json[i]["universe"]["rootPlaceId"], StudioAccessToApisAllowed: false, CurrentUserHasEditPermissions: false, UniverseAvatarType: "PlayerChoice" })
                    return
                }
            }
        }
    }

    if (filesystem.existsSync("./games.json")) {
        var json = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

        if (json.length > 0) {
            for (var i = 0; i < json.length; i++) {
                if (json[i]["rootPlaceId"] == req.query.placeId || json[i]["id"] == req.query.universeId) {
                    res.status(200).json({ Name: json[i]["name"], Description: json[i]["description"], RootPlace: json[i]["rootPlaceId"], StudioAccessToApisAllowed: json[i]["studioAccessToApisAllowed"], CurrentUserHasEditPermissions: true, UniverseAvatarType: "PlayerChoice" })
                    return
                }
            }
        }
        else {
            res.status(200).send("{\"Name\":\"ReLive Place\", \"Description\":\"A ReLive place launched from the launcher\", \"RootPlace\":1, \"StudioAccessToApisAllowed\":true,\"CurrentUserHasEditPermissions\":true,\"UniverseAvatarType\":\"PlayerChoice\"}")
            return
        }
    }
    res.status(200).send("{\"Name\":\"ReLive Place\", \"Description\":\"A ReLive place launched from the launcher\", \"RootPlace\":1, \"StudioAccessToApisAllowed\":true,\"CurrentUserHasEditPermissions\":true,\"UniverseAvatarType\":\"PlayerChoice\"}")
})

app.get("/Game/LuaWebService/HandleSocialRequest.ashx", async (req, res) => {
    if (req.query.method == "IsInGroup") {
        res.status(200).send("<Value Type=\"boolean\">false</Value>")
    }
    else if (req.query.method == "GetGroupRank") {
        res.status(200).send("<Value Type=\"integer\">0</Value>")
    }
    else if (req.query.method == "IsFriendsWith") {
        if (isNumeric(req.query.playerid) && isNumeric(req.query.userid)) {
            var verified = false
            if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
                if (filesystem.existsSync(RBDFpath)) {
                    var areFriends = false
                    const stream = filesystem.createReadStream(RBDFpath)

                    const rl = readline.createInterface({
                        input: stream,
                        crlfDelay: Infinity
                    })

                    for await (const line of rl) {
                        if (line == "RBDF==") {
                            verified = true
                        }
                        else {
                            if (line.startsWith("<Friendship")) {
                                if (line == "<Friendship Receiver=" + req.query.playerid + " Sender=" + req.query.userid + ">" || line == "<Friendship Receiver=" + req.query.userid + " Sender=" + req.query.playerid + ">") {
                                    areFriends = true
                                    if (verbose == true && debuglevel == 2) {
                                        console.log("\x1b[32m%s\x1b[0m", "<DEBUG> Found a friendship between these two userIds, setting the value to true.")
                                    }
                                }
                            }
                        }
                    }
                    stream.destroy()
                    rl.close()
                    if (verified == true) {
                        res.status(200).send("<Value type=\"boolean\">" + areFriends + "</Value>")
                    }
                    else {
                        res.status(200).send("<Value type=\"boolean\">false</Value>")
                    }
                }
                else {
                    res.status(200).send("<Value type=\"boolean\">false</Value>")
                }
            }
            else {
                res.status(200).send("<Value type=\"boolean\">false</Value>")
            }
        }
        else {
            res.status(400).end()
        }
    }
    else {
        if (verbose) console.log("\x1b[33m%s\x1b[0m", "<STUB> Unknown SocialRequest method: " + req.query.method)
        res.status(200).end()
    }
})

app.get("/universes/:id/cloudeditenabled", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"enabled\":false}") //Required for creating place in 2018+ studio
})

app.get("/v1/user/is-verified-creator", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"isVerifiedCreator\": true}")
})
app.get("/v1/users/:userid/groups/roles", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"data\":[]}") //STUB
})

app.get("/localization/games/:id/configure", (_, res) => {
    res.status(200).get("<pre>*insert localization configuration page here*</pre>")
})

app.get("/v1/universes/:id/permissions", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (forceCanManageTrue) {
        res.status(200).send("{\"canManage\":true,\"canCloudEdit\":false}")
    }
    else {
        if (filesystem.existsSync("./games.json")) {
            var json = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

            if (json.length > 0) {
                var canManage = false
                for (var i = 0; i < json.length; i++) {
                    if (json[i]["id"] == req.params.id && json[i]["creatorTargetId"] == userId) {
                        canManage = true
                        break
                    }
                }
                res.status(200).send("{\"canManage\":" + canManage + ",\"canCloudEdit\":false}")
            }
            else {
                res.status(200).send("{\"canManage\":false,\"canCloudEdit\":false}")
            }
        }
        else {
            res.status(200).send("{\"canManage\":true,\"canCloudEdit\":false}")
        }
    }
})

app.get("/places/:id/settings", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var games = filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]"
    var gamesjson = JSON.parse(games)

    if (gamesjson.length > 0) {
        var found = false
        gamesjson.forEach((game) => {
            if (game["rootPlaceId"] == req.params.id) {
                found = true
                res.status(200).send("{\"Creator\":{\"Name\":\"" + game["creatorName"] + ",\"CreatorType\":1,\"CreatorTargetId\":" + game["creatorTargetId"] + "}}")
                return
            }
        })
        if (found == false) res.status(200).send("{\"Creator\":{\"Name\":\"" + username + ",\"CreatorType\":1,\"CreatorTargetId\":" + userId + "}}")
    }
    else {
        res.status(200).send("{\"Creator\":{\"Name\":\"" + username + ",\"CreatorType\":1,\"CreatorTargetId\":" + userId + "}}")
    }
})

app.get("/Game/Badge/HasBadge.ashx", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/Game/Badge/HasBadge.ashx?UserID=" + req.query.UserID + "&BadgeID=" + req.query.BadgeID,
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementext = ""
        if (enableBadges == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.startsWith("<Badge userId=" + req.query.UserID) && line.includes("badgeId=" + req.query.BadgeID)) {
                        replacementext = line
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementext != "") {
                        res.status(200).send("Success")
                    }
                    else {
                        res.status(200).send("Failure")
                    }

                }
                else {
                    res.status(200).send("Failure")
                }
            }
            else {
                res.status(200).send("Failure")
            }
        }
        else {
            res.status(200).send("Failure")
        }
    }
})

app.get("/v1/users/:uid/badges/awarded-dates", async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/v1/users/:uid/badges/awarded-dates?badgeIds=" + (typeof (req.query.badgeIds) == "object" ? req.query.badgeIds.join(',') : req.query.badgeIds),
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementext = ""
        if (enableBadges == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                var badges = []
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.startsWith("<Badge userId=" + req.params.uid) && line.endsWith(">")) {
                        badges.push(line)
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (badges.length > 0) {
                        var jsondata = ""

                        if (typeof (req.query.badgeIds) == "string") {
                            var splitted = []
                            if (req.query.badgeIds.includes(',')) splitted = req.query.badgeIds.split(',');

                            if (splitted.length > 0) {
                                for (var i = 0; i < splitted.length; i++) {
                                    badges.forEach((badgedata) => {
                                        if (badgedata.includes("badgeId=" + splitted[i])) {
                                            if (badgedata.includes("awardDate=\"")) {
                                                const regex = new RegExp("awardDate=\"(.*)\"")
                                                var match = regex.exec(badgedata)
                                                if (match != null && match.length > 0) {
                                                    jsondata += "{\"badgeId\": " + splitted[i] + ", \"awardedDate\": \"" + match[1] + "\"}, "
                                                }
                                            }
                                        }
                                    })
                                }
                            }
                            else {
                                badges.forEach((badgedata) => {
                                    if (badgedata.includes("badgeId=" + req.query.badgeIds)) {
                                        if (badgedata.includes("awardDate=\"")) {
                                            const regex = new RegExp("awardDate=\"(.*)\"")
                                            var match = regex.exec(badgedata)
                                            if (match != null && match.length > 0) {
                                                jsondata += "{\"badgeId\": " + req.query.badgeIds + ", \"awardedDate\": \"" + match[1] + "\"}, "
                                            }
                                        }
                                    }
                                })
                            }
                        }
                        else if (typeof (req.query.badgeIds) == "object") {
                            if (req.query.badgeIds != undefined) {
                                for (var i = 0; i < req.query.badgeIds.length; i++) {
                                    badges.forEach((badgedata) => {
                                        if (badgedata.includes("badgeId=" + req.query.badgeIds[i])) {
                                            if (badgedata.includes("awardDate=\"")) {
                                                const regex = new RegExp("awardDate=\"(.*)\"")
                                                var match = regex.exec(badgedata)
                                                if (match != null && match.length > 0) {
                                                    jsondata += "{\"badgeId\": " + req.query.badgeIds[i] + ", \"awardedDate\": \"" + match[1] + "\"}, "
                                                }
                                            }
                                        }
                                    })
                                }
                            }
                        }
                        res.status(200).send("{\"data\": [" + jsondata.slice(0, jsondata.length - 2) + "]}")
                    }
                    else {
                        res.status(200).send("{\"data\": []}")
                    }

                }
                else {
                    res.status(200).send("{\"data\": []}")
                }
            }
            else {
                res.status(200).send("{\"data\": []}")
            }
        }
        else {
            res.status(200).send("{\"data\": []}")
        }
    }
})
async function getUsernameFromMemory(userid) {
    var value = "unknown"

    memoryUsers.forEach((user) => {
        if (user["userId"] == userid) {
            if (user["username"] != undefined) {
                value = user["username"]
                return
            }
        }
    })
    return value
}

app.get("/badges/list-badges-for-place/json", (_, res) => {
    res.status(200).send("{\"Badges\": []. \"FinalPage\": true, \"PageSize\": 50}")
})
app.post("/Game/Badge/AwardBadge.ashx", async (req, res) => {
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/Game/Badge/AwardBadge.ashx?UserID=" + req.query.UserID + "&BadgeID=" + req.query.BadgeID,
                method: "POST"
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var sent = false
        if (enableBadges == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            memoryUserBadge.forEach((array) => {
                if (array["userId"] == req.query.UserID && array["badgeId"] == req.query.BadgeID) {
                    res.status(200).send(0)
                    sent = true
                    return
                }
            })
            if (sent == true) return
            memoryUserBadge.push({ "userId": req.query.UserID, "badgeId": req.query.BadgeID });
            var verified = false
            var replacementtext = ""
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.startsWith("<Badge userId=" + req.query.UserID + " badgeId=" + req.query.BadgeID) && line.endsWith(">")) {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        res.status(200).send(0)
                        return
                    }
                    else {
                        filesystem.appendFileSync(RBDFpath, "<Badge userId=" + req.query.UserID + " badgeId=" + req.query.BadgeID + " awardDate=\"" + new Date().toISOString() + "\">\r\n")
                    }

                }
                else {
                    //do nothing
                }
            }
            else {
                filesystem.writeFileSync(RBDFpath, "RBDF==\r\n--This is a ReLive Datastore File! This is important if you want to save your datastore/badges/followers!\r\n\r\n")
                filesystem.appendFileSync(RBDFpath, "<Badge userId=" + req.query.UserID + " badgeId=" + req.query.BadgeID + " awardDate=\"" + new Date().toISOString() + "\">\r\n")
            }
        }
        if (isNumeric(req.query.BadgeID)) {
            var file = filesystem.readFileSync("./badges.json")
            var jsonresult = JSON.parse(file)
            if (jsonresult[req.query.BadgeID.toString()] != undefined) {
                getUsernameFromMemory(req.query.UserID).then((usernameresult) => {
                    res.send(usernameresult + " won " + username + "'s \"" + jsonresult[req.query.BadgeID.toString()] + "\" award!")
                })
                sent = true
                return
            }
            if (sent == false) {
                if (isRobloxAvailable) {
                    var options1 = {
                        host: (proxyUrl != "" ? 'badges.' + proxyUrl : 'badges.roblox.com'),
                        port: 443,
                        path: '/v1/badges/' + req.query.BadgeID,
                        method: "GET"
                    }
                    https.get(options1, (res2) => {
                        var infoiresult = ""
                        res2.setEncoding("utf8")
                        res2.on("data", (chunk) => {
                            infoiresult += chunk
                        })
                        res2.on("end", () => {
                            var jsoninfo1 = JSON.parse(infoiresult)
                            getUsernameFromMemory(req.query.UserID).then((usernameresult) => {
                                if (jsoninfo1["name"] != undefined) {
                                    res.send(usernameresult + " won " + username + "'s " + jsoninfo1["name"])
                                    sent = true
                                }
                                else {
                                    if (sent == false) res.send(usernameresult + " won " + username + "'s \"Stub Badge Name\" award!")
                                }
                            })
                        })
                    })
                }
                else {
                    getUsernameFromMemory(req.query.userId).then((usernameresult) => {
                        if (sent == false) res.send(usernameresult + " won " + username + "'s \"Stub Badge Name\" award!")
                        sent = true
                    })
                }
            }
            if (verbose) {
                console.log("\x1b[32m%s\x1b[0m", "<INFO> Awarding Badge: " + req.query.BadgeID)
            }

        }
        else {
            res.status(400).end()
        }
    }
})

app.post("/assets/award-badge", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/assets/award-badge?userId=" + req.query.userId + "&badgeId=" + req.query.badgeId,
                method: "POST"
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write("")
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var sent = false
        if (enableBadges == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            memoryUserBadge.forEach((array) => {
                if (array["userId"] == req.query.userId && array["badgeId"] == req.query.badgeId) {
                    res.status(200).send(0)
                    sent = true
                    return
                }
            })
            if (sent == true) return
            var verified = false
            var replacementtext = ""
            memoryUserBadge.push({ "userId": req.query.userId, "badgeId": req.query.badgeId });
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.startsWith("<Badge userId=" + req.query.userId + " badgeId=" + req.query.badgeId) && line.endsWith(">")) {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        res.status(200).send(0)
                        return
                    }
                    else {
                        filesystem.appendFileSync(RBDFpath, "<Badge userId=" + req.query.userId + " badgeId=" + req.query.badgeId + " awardDate=\"" + new Date().toISOString() + "\">\r\n")
                    }

                }
                else {
                    //do nothing
                }
            }
            else {
                filesystem.writeFileSync(RBDFpath, "RBDF==\r\n--This is a ReLive Datastore File! This is important if you want to save your datastore/badges/followers!\r\n\r\n")
                filesystem.appendFileSync(RBDFpath, "<Badge userId=" + req.query.userId + " badgeId=" + req.query.badgeId + " awardDate=\"" + new Date().toISOString() + "\">\r\n")
            }
        }
        if (isNumeric(req.query.badgeId)) {
            var file = filesystem.readFileSync("./badges.json")
            var jsonresult = JSON.parse(file)
            if (jsonresult[req.query.badgeId.toString()] != undefined) {
                getUsernameFromMemory(req.query.userId).then((usernameresult) => {
                    res.send(usernameresult + " won " + username + "'s " + jsonresult[req.query.badgeId.toString()])
                })
                sent = true
                return
            }
            if (sent == false) {
                if (isRobloxAvailable) {
                    var options1 = {
                        host: (proxyUrl != "" ? 'badges.' + proxyUrl : 'badges.roblox.com'),
                        port: 443,
                        path: '/v1/badges/' + req.query.badgeId,
                        method: "GET"
                    }
                    https.get(options1, (res2) => {
                        var infoiresult = ""
                        res2.setEncoding("utf8")
                        res2.on("data", (chunk) => {
                            infoiresult += chunk
                        })
                        res2.on("end", () => {
                            var jsoninfo1 = JSON.parse(infoiresult)
                            getUsernameFromMemory(req.query.userId).then((usernameresult) => {
                                if (jsoninfo1["name"] != undefined) {
                                    res.send(usernameresult + " won " + username + "'s \"" + jsoninfo1["name"] + "\" award!")
                                    sent = true
                                }
                                else {
                                    if (sent == false) res.send(usernameresult + " won " + username + "'s \"Stub Badge Name\" award!")
                                }
                            })
                        })
                    })
                }
            }
            else {
                getUsernameFromMemory(req.query.userId).then((usernameresult) => {
                    if (sent == false) res.send(usernameresult + " won " + username + "'s \"Stub Badge Name\" award!")
                    sent = true
                })
            }
            if (verbose) {
                console.log("\x1b[32m%s\x1b[0m", "<INFO> Awarding Badge: " + req.query.badgeId)
            }

        }
        else {
            res.status(400).end()
        }
    }
})

app.get("/v1/gametemplates", (_, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"data\":[" + (filesystem.existsSync("./gametemplates.json") ? filesystem.readFileSync("./gametemplates.json", "utf8") : "") + "]}")
})

app.post("/points/award-points", (req, res) => {
    //STUB
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"success\": true, \"userId\": " + req.query.userId + ", \"userGameBalance\": " + req.query.amount + ", \"userBalance\": " + req.query.amount + ", \"pointsAwarded\": " + req.query.amount + "}")
})

app.get("/IDE/Upload.aspx", (_, res) => {
    res.status(200).send("<pre>Uploading maps is not supported in 2020E and below, since it's supposed to be local anyways. HOWEVER! You can upload your game locally if you allow uploading files and use 2020M+</pre>")
})

app.get("/ide/publish", (_, res) => {
    res.status(200).send("<pre>Viewing published games is not supported in 2017L and below, use 2018+ clients to view the published maps.</pre>")
})

app.get("/UI/Save.aspx", (_, res) => {
    res.status(200).send("<pre>Saving assets to the server is not supported.</pre>")
})

app.get("/v1/user/groups/canmanage", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"data\":[]}")
})

function getMD5FileHash(path) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash("md5")
        const stream = filesystem.createReadStream(path)
        stream.on("error", err => reject(err))
        stream.on("data", chunk => hash.update(chunk))
        stream.on("end", () => resolve(hash.digest('hex')))
    })
}
app.get("/GetAllowedMD5Hashes/", async (_, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        var options = {
            host: ip,
            port: 80,
            path: "/GetAllowedMD5Hashes/?apiKey=",
            method: "GET"
        }

        http.get(options, (res1) => {
            res1.setEncoding("utf8")

            var result = ""
            res1.on("data", (chunk) => {
                result += chunk
            })

            res1.on("end", () => {
                res.status(200).send(result)
            })
        })
    }
    else {
        if (filesystem.existsSync("./RobloxPlayerBeta.exe")) {
            const hash = await getMD5FileHash("./RobloxPlayerBeta.exe")
            res.status(200).send("{\"data\":[\"" + hash + "\"]}")
        }
        else {
            res.status(200).send("{\"data\":[\"\"]}")
        }
    }
})

app.get("/GetAllowedSecurityVersions/", (_, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        var options = {
            host: ip,
            port: 80,
            path: "/GetAllowedSecurityVersions/?apiKey=",
            method: "GET"
        }

        http.get(options, (res1) => {
            res1.setEncoding("utf8")

            var result = ""
            res1.on("data", (chunk) => {
                result += chunk
            })

            res1.on("end", () => {
                res.status(200).send(result)
            })
        })
    }
    else {
        if (filesystem.existsSync("./version.txt")) {
            var stringcheck = filesystem.readFileSync("./version.txt", "utf8")
            if (stringcheck.includes('[') || stringcheck.includes(']') || stringcheck.includes('{') || stringcheck.includes('}')) {
                console.log("\x1b[31m%s\x1b[0m", "<ERROR> Special characters are not allowed in version.txt")
                res.status(200).send("{\"data\":[]}")
                return
            }
            res.status(200).send("{\"data\":[" + filesystem.readFileSync("./version.txt") + "]}")
        }
        else {
            res.status(200).send("{\"data\":[\"0.0.0pcplayer\"]}")
        }
    }
})

app.post("/v1/places/:placeId", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var found = false
    var found1 = false
    if (filesystem.existsSync("./gametemplates.json")) {
        var jsondata = JSON.parse("{\"data\": [" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]}")

        if (jsondata["data"].length > 0) {
            jsondata["data"].forEach((template) => {
                if (template["universe"]["rootPlaceId"] == req.query.placeId) {
                    found1 = true
                    res.status(200).send("{\"id\": " + req.params.placeId + ", \"universeId\": " + template["universe"]["id"] + ", \"name\": \"" + req.body.name + "\", \"description\": \"" + req.body.description + "\"}")
                    return
                }
            })
        }
        else {
            res.status(200).send("{\"id\": " + req.params.placeId + ", \"universeId\": 2, \"name\": \"" + req.body.name + "\", \"description\": \"" + req.body.description + "\"}")
        }
    }

    if (found1 == false) {
        if (filesystem.existsSync("./games.json")) {
            var jsondata = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

            if (jsondata.length > 0) {
                jsondata.forEach((game) => {
                    if (game["rootPlaceId"] == req.query.placeId) {
                        found = true
                        res.status(200).send("{\"id\": " + req.params.placeId + ", \"universeId\": " + game["id"] + ", \"name\": \"" + req.body.name + "\", \"description\": \"" + req.body.description + "\"}")
                        return
                    }
                })
            }
            else {
                res.status(200).send("{\"id\": " + req.params.placeId + ", \"universeId\": 2, \"name\": \"" + req.body.name + "\", \"description\": \"" + req.body.description + "\"}")
            }
        }
        if (found == false) res.status(200).send("{\"id\": " + req.params.placeId + ", \"universeId\": 2, \"name\": \"" + req.body.name + "\", \"description\": \"" + req.body.description + "\"}")
    }
})

app.patch("/v1/places/:placeId", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var found = false
    var found1 = false
    var oldname = ""
    var olddescription = ""
    var oldApiAccess = false


    if (filesystem.existsSync("./gametemplates.json")) {
        var jsondata = JSON.parse("{\"data\": [" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]}")

        if (jsondata["data"].length > 0) {
            jsondata["data"].forEach((template) => {
                if (template["universe"]["rootPlaceId"] == req.query.placeId) {
                    found1 = true
                    res.status(200).send("{\"id\": " + req.params.placeId + ", \"universeId\": " + template["universe"]["id"] + ", \"name\": \"" + req.body.name + "\", \"description\": \"" + req.body.description + "\"}")
                    return
                }
            })
        }
        else {
            res.status(200).send("{\"id\": " + req.params.placeId + ", \"universeId\": 2, \"name\": \"" + req.body.name + "\", \"description\": \"" + req.body.description + "\"}")
        }
    }

    if (found1 == false) {
        if (filesystem.existsSync("./games.json")) {
            var jsondata = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))
            var marketplacejson = JSON.parse(filesystem.readFileSync("./marketplace.json", "utf8"))

            if (jsondata.length > 0) {
                for (var i = 0; i < jsondata.length; i++) {
                    if (jsondata[i]["rootPlaceId"] == req.params.placeId) {
                        found = true
                        oldname = jsondata[i]["name"]
                        olddescription = jsondata[i]["description"]
                        oldApiAccess = jsondata[i]["studioAccessToApisAllowed"]
                        jsondata[i]["updated"] = new Date(Date.now()).toISOString()
                        var keys = Object.keys(req.body)

                        for (var x = 0; x < keys.length; x++) {
                            if (jsondata[i][keys[x]] != undefined) {
                                jsondata[i][keys[x]] = req.body[keys[x]]

                            }
                        }
                        break
                    }
                }
                for (var i = 0; i < marketplacejson.length; i++) {
                    if (marketplacejson[i]["id"] == req.params.placeId) {
                        if (req.body.name != undefined) marketplacejson[i]["name"] = (req.body.name != undefined ? req.body.name : oldname)
                        if (req.body.description != undefined) marketplacejson[i]["description"] = (req.body.description != undefined ? req.body.description : olddescription)
                        break
                    }
                }

                var jsondatarecompiled = JSON.stringify(jsondata, null, 4)
                var marketplacerecompiled = JSON.stringify(marketplacejson, null, 4)

                filesystem.unlinkSync("./games.json")
                filesystem.unlinkSync("./marketplace.json")

                filesystem.writeFileSync("./games.json", jsondatarecompiled)
                filesystem.writeFileSync("./marketplace.json", marketplacerecompiled)

                jsondata.forEach((game) => {
                    if (game["rootPlaceId"] == req.params.placeId) {
                        found = true
                        res.status(200).send("{\"id\": " + req.params.placeId + ", \"universeId\": " + game["id"] + ", \"name\": \"" + (req.body.name != undefined ? req.body.name : oldname) + "\", \"description\": \"" + (req.body.description != undefined ? req.body.description : olddescription).replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") + "\"}")
                        return
                    }
                })
            }
            else {
                res.status(200).send("{\"id\": " + req.params.placeId + ", \"universeId\": 2, \"name\": \"" + req.body.name + "\", \"description\": \"" + req.body.description + "\"}")
            }
        }
        if (found == false) res.status(200).send("{\"id\": " + req.params.placeId + ", \"universeId\": 2, \"name\": \"" + req.body.name + "\", \"description\": \"" + req.body.description + "\"}")
    }
})

app.patch("/v1/universes/:id/configuration", (req, res) => {
    var found = false
    if (filesystem.existsSync("./games.json")) {
        var jsondata = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))
        var marketplacejson = JSON.parse(filesystem.readFileSync("./marketplace.json", "utf8"))
        var placeid = 1818
        var oldname = ""
        var olddescription = ""
        var oldApiAccess = false

        if (jsondata.length > 0) {
            for (var i = 0; i < jsondata.length; i++) {
                if (jsondata[i]["id"] == req.params.id) {
                    found = true
                    placeid = jsondata[i]["rootPlaceId"]
                    oldname = jsondata[i]["name"]
                    olddescription = jsondata[i]["description"]
                    oldApiAccess = jsondata[i]["studioAccessToApisAllowed"]
                    jsondata[i]["updated"] = new Date(Date.now()).toISOString()
                    var keys = Object.keys(req.body)

                    for (var x = 0; x < keys.length; x++) {
                        if (jsondata[i][keys[x]] != undefined) {
                            jsondata[i][keys[x]] = req.body[keys[x]]

                        }
                    }
                    break
                }
            }
            for (var i = 0; i < marketplacejson.length; i++) {
                if (marketplacejson[i]["id"] == placeid) {
                    if (req.body.name != undefined) marketplacejson[i]["name"] = (req.body.name != undefined ? req.body.name : oldname)
                    if (req.body.description != undefined) marketplacejson[i]["description"] = (req.body.description != undefined ? req.body.description : olddescription)
                    break
                }
            }

            var jsondatarecompiled = JSON.stringify(jsondata, null, 4)
            var marketplacerecompiled = JSON.stringify(marketplacejson, null, 4)

            filesystem.unlinkSync("./games.json")
            filesystem.unlinkSync("./marketplace.json")

            filesystem.writeFileSync("./games.json", jsondatarecompiled)
            filesystem.writeFileSync("./marketplace.json", marketplacerecompiled)
            res.status(200).send("{\"allowPrivateServers\": true, \"privateServerPrice\": 0, \"id\": " + placeid + ", \"name\": \"" + (req.body.name != undefined ? req.body.name : oldname) + "\", \"description\": \"" + (req.body.description != undefined ? req.body.description : olddescription) + "\", \"studioAccessToApisAllowed\": " + (req.body.studioAccessToApisAllowed != undefined ? req.body.studioAccessToApisAllowed : oldApiAccess) + ", \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"isArchived\": false}")
        }
        else {
            res.status(200).send("{\"allowPrivateServers\": true, \"privateServerPrice\": 0, \"id\": 1818, \"name\": \"" + (req.body.name != undefined ? req.body.name : "") + "\", \"description\": \"" + (req.body.description != undefined ? req.body.description : "") + "\", \"studioAccessToApisAllowed\": " + (req.body.studioAccessToApisAllowed != undefined ? req.body.studioAccessToApisAllowed : "true") + ", \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"isArchived\": false}")
        }
    }
    if (found == false) res.status(200).send("{\"allowPrivateServers\": true, \"privateServerPrice\": 0, \"id\": 1818, \"name\": \"" + (req.body.name != undefined ? req.body.name : "") + "\", \"description\": \"" + (req.body.description != undefined ? req.body.description : "") + "\", \"studioAccessToApisAllowed\": " + (req.body.studioAccessToApisAllowed != undefined ? req.body.studioAccessToApisAllowed : "true") + ", \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"isArchived\": false}")
})

app.patch("/v2/universes/:id/configuration", (req, res) => {
    var found = false
    if (filesystem.existsSync("./games.json")) {
        var jsondata = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))
        var marketplacejson = JSON.parse(filesystem.readFileSync("./marketplace.json", "utf8"))
        var placeid = 1818
        var oldname = ""
        var olddescription = ""
        var oldApiAccess = false

        if (jsondata.length > 0) {
            for (var i = 0; i < jsondata.length; i++) {
                if (jsondata[i]["id"] == req.params.id) {
                    found = true
                    placeid = jsondata[i]["rootPlaceId"]
                    oldname = jsondata[i]["name"]
                    olddescription = jsondata[i]["description"]
                    oldApiAccess = jsondata[i]["studioAccessToApisAllowed"]
                    jsondata[i]["updated"] = new Date(Date.now()).toISOString()
                    var keys = Object.keys(req.body)

                    for (var x = 0; x < keys.length; x++) {
                        if (jsondata[i][keys[x]] != undefined) {
                            jsondata[i][keys[x]] = req.body[keys[x]]

                        }
                    }
                    break
                }
            }
            for (var i = 0; i < marketplacejson.length; i++) {
                if (marketplacejson[i]["id"] == placeid) {
                    if (req.body.name != undefined) marketplacejson[i]["name"] = (req.body.name != undefined ? req.body.name : oldname)
                    if (req.body.description != undefined) marketplacejson[i]["description"] = (req.body.description != undefined ? req.body.description : olddescription)
                    break
                }
            }

            var jsondatarecompiled = JSON.stringify(jsondata, null, 4)
            var marketplacerecompiled = JSON.stringify(marketplacejson, null, 4)

            filesystem.unlinkSync("./games.json")
            filesystem.unlinkSync("./marketplace.json")

            filesystem.writeFileSync("./games.json", jsondatarecompiled)
            filesystem.writeFileSync("./marketplace.json", marketplacerecompiled)
            res.status(200).send("{\"allowPrivateServers\": true, \"privateServerPrice\": 0, \"id\": " + placeid + ", \"name\": \"" + (req.body.name != undefined ? req.body.name : oldname) + "\", \"description\": \"" + (req.body.description != undefined ? req.body.description.replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") : olddescription.replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"")) + "\", \"studioAccessToApisAllowed\": " + (req.body.studioAccessToApisAllowed != undefined ? req.body.studioAccessToApisAllowed : oldApiAccess) + ", \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"isArchived\": false}")
        }
        else {
            res.status(200).send("{\"allowPrivateServers\": true, \"privateServerPrice\": 0, \"id\": 1818, \"name\": \"" + (req.body.name != undefined ? req.body.name : "") + "\", \"description\": \"" + (req.body.description != undefined ? req.body.description.replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") : "") + "\", \"studioAccessToApisAllowed\": " + (req.body.studioAccessToApisAllowed != undefined ? req.body.studioAccessToApisAllowed : "true") + ", \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"isArchived\": false}")
        }
    }
    if (found == false) res.status(200).send("{\"allowPrivateServers\": true, \"privateServerPrice\": 0, \"id\": 1818, \"name\": \"" + (req.body.name != undefined ? req.body.name : "") + "\", \"description\": \"" + (req.body.description != undefined ? req.body.description.replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") : "") + "\", \"studioAccessToApisAllowed\": " + (req.body.studioAccessToApisAllowed != undefined ? req.body.studioAccessToApisAllowed : "true") + ", \"permissions\": { \"IsThirdPartyTeleportAllowed\": true, \"IsThirdPartyAssetAllowed\": true, \"IsThirdPartyPurchaseAllowed\": true, \"IsClientTeleportAllowed\": true }, \"universeAvatarMinScales\": {\"height\": 0.9, \"width\": 0.7, \"head\": 0.95, \"depth\": 0, \"proportion\": 0, \"bodyType\": 0}, \"universeAvatarMaxScales\": {\"height\": 1.05, \"width\": 1, \"head\": 1, \"depth\": 1, \"proportion\": 1, \"bodyType\": 1}, \"isArchived\": false}")
})

app.post("/v1/autolocalization/games/:id/autolocalizationtable", (req, res) => {
    if (req.params.id > 0) {
        res.status(200).send("{\"isAutolocalizationEnabled\": false, \"shouldUseLocalizationTable\": false, \"autoLocalizationTableId\": \"" + randomUUID() + "\", \"assetId\": 0}") //STUB
    }
    else {
        res.status(400).send("{\"errors\": [{ \"code\": 14, \"message\": \"Invalid game id\"}]}")
    }
})

app.get("/v1/autolocalization/games/:id", (_, res) => {
    res.status(200).send("{}")
})
app.get("/v1/source-language/games/:id", (req, res) => {
    if (req.params.id > 0) {
        res.status(200).send("{\"name\": \"English\", \"nativeName\": \"English\", \"languageCode\": \"en\"}")
    }
    else {
        res.status(400).send("{\"errors\": [{\"code\":14, \"message\": \"Invalid game id\"}]}")
    }
})

app.get("/v1/automatic-translation/games/:id/feature-status", (req, res) => {
    if (req.params.id > 0) {
        res.status(200).send("{\"gameId\": " + req.params.id + ", \"isAutomaticTranslationAllowed\": false, \"isAutomaticTranslationSwitchesUIEnabled\": false}")
    }
    else {
        res.status(500).send("{\"errors\":[{\"code\": 0, \"message\": \"InternalServerError\"}]}")
    }
})

app.get("/v1/supported-languages/games/:id/automatic-translation-status", (req, res) => {
    if (req.params.id > 0) {
        res.status(200).send("{\"data\":[{\"languageCodeType\": \"Language\", \"languageCode\": \"en\", \"isAutomaticTranslationEnabled\": false}]}")
    }
    else {
        res.status(400).send("{\"errors\": [{\"code\": 14, \"message\": \"Invalid game id\"}]}")
    }
})

app.get("/v1/automatic-translation/languages/:lang/target-languages", (req, res) => {
    res.status(200).send("{\"sourceLanguage\": \"" + req.params.lang + "\", \"targetLanguages\": []}")
})
app.get("/v1/users/:userid/items/gamepass/:passid", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/v1/users/" + req.params.userid + "/itmes/gamepass/" + req.params.passid,
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
        } catch {
            res.status(500).end()
        }
    }
    else {
        if (typeof (req.params.userid) == "number" && typeof (req.params.passid) == "number") {
            var verified = false
            var hasOwnedAsset = false
            if (enableOwnedAssets == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
                if (filesystem.existsSync(RBDFpath)) {
                    const stream = filesystem.createReadStream(RBDFpath)

                    const rl = readline.createInterface({
                        input: stream,
                        crlfDelay: Infinity
                    })

                    for await (const line of rl) {
                        if (line == "RBDF==") {
                            verified = true
                        }
                        else if (line.trim() == "<OwnedAsset userId=" + req.params.userid + " AssetId=" + req.params.passid + ">") {
                            hasOwnedAsset = true
                        }
                    }
                    stream.destroy()
                    rl.close()
                    if (verified == true) {
                        if (hasOwnedAsset == true) {
                            var assetname = await getAssetName(req.params.passid)
                            res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[{\"id\":" + req.params.passid + ", \"name\": \"" + assetname + "\", \"type\": \"GamePass\", \"instanceId\": null}]}")
                        }
                        else {
                            res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
                        }
                    }
                    else {
                        res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
                    }
                }
                else {
                    res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
                }
            }
            else {
                res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
            }
        }
        else {
            res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\":[]}")
        }
    }
})

async function getAssetName(id) {
    var result = "Stub Place/Product Name"
    if (filesystem.existsSync("./marketplace.json")) {
        var jsondata = JSON.parse(filesystem.readFileSync("./marketplace.json"))
        jsondata.forEach((asset) => {
            if (asset["id"] != undefined) {
                if (asset["id"] == id) {
                    if (isNumeric(id)) {
                        result = ((asset["name"] != undefined) ? asset["name"] : "Stub Place/Product Name")
                        return
                    }
                }
            }
        })
    }
    return result
}

app.get("/Marketplace/productinfo", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var sent = false
    if (filesystem.existsSync("./marketplace.json")) {
        var jsondata = JSON.parse(filesystem.readFileSync("./marketplace.json"))

        jsondata.forEach((asset) => {
            if (asset["id"] != undefined) {
                if (asset["id"] == ((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId)) {
                    if (isNumeric(((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId))) {
                        res.status(200).send("{\"TargetId\":" + ((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId) + ", \"ProductType\":\"User Product\", \"AssetId\":" + ((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId) + ", \"ProductId\":" + ((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId) + ",\"Name\":\"" + ((asset["name"] != undefined) ? asset["name"] : "Stub Place/Product Name") + "\",\"Description\":\"" + ((asset["description"] != undefined) ? asset["description"].replace(new RegExp("\"", "g"), "\\\"").replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n") : "") + "\", \"AssetTypeId\":" + ((asset["assetType"] != undefined && typeof (asset["assetType"]) == "number") ? asset["assetType"] : "34") + ", \"Creator\": {\"Id\":" + (asset["creatorTargetId"] != undefined ? asset["creatorTargetId"] : userId) + ", \"Name\":\"" + (asset["creatorName"] != undefined ? asset["creatorName"] : username) + "\", \"CreatorType\":\"User\",\"CreatorTargetId\":" + (asset["creatorTargetId"] != undefined ? asset["creatorTargetId"] : userId) + "}, \"IconImageAssetId\":" + ((asset["imageId"] != undefined && typeof (asset["imageId"]) == "number") ? asset["imageId"] : "133293265") + ",\"Created\":\"2013-10-31T18:39:46.763Z\",\"Updated\":\"2016-10-02T01:06:11.017Z\",\"PriceInRobux\":" + ((asset["robux"] != undefined && asset["robux"] > -1) ? asset["robux"] : "0") + ",\"PriceInTickets\":null, \"Sales\":2763, \"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false, \"Remaining\":null, \"MinimumMembershipLevel\":0, \"ContentRatingTypeId\":0}")
                        sent = true
                    }
                    else {
                        res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
                    }
                }
            }
        })
        if (sent) return
        if (isNumeric(((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId))) {
            res.status(200).send("{\"TargetId\":" + ((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId) + ", \"ProductType\":\"User Product\", \"AssetId\":" + ((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId) + ", \"ProductId\":" + ((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId) + ",\"Name\":\"Stub Place/Product Name\",\"Description\":\"\\\"nah nah, also about the icon, this yo god?\\\"\", \"AssetTypeId\":34, \"Creator\": {\"Id\":" + userId + ", \"Name\":\"" + username + "\", \"CreatorType\":\"User\",\"CreatorTargetId\":" + userId + "}, \"IconImageAssetId\":133293265,\"Created\":\"2013-10-31T18:39:46.763Z\",\"Updated\":\"2016-10-02T01:06:11.017Z\",\"PriceInRobux\":100,\"PriceInTickets\":null, \"Sales\":2763, \"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false, \"Remaining\":null, \"MinimumMembershipLevel\":0, \"ContentRatingTypeId\":0}")
        }
        else {
            res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
        }
    }
    else {
        if (isNumeric(((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId))) {
            res.status(200).send("{\"TargetId\":" + ((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId) + ", \"ProductType\":\"User Product\", \"AssetId\":" + ((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId) + ", \"ProductId\":" + ((req.query.assetid != undefined) ? req.query.assetid : req.query.assetId) + ",\"Name\":\"Stub Place/Product Name\",\"Description\":\"\\\"nah nah, also about the icon, this yo god?\\\"\", \"AssetTypeId\":34, \"Creator\": {\"Id\":" + userId + ", \"Name\":\"" + username + "\", \"CreatorType\":\"User\",\"CreatorTargetId\":" + userId + "}, \"IconImageAssetId\":133293265,\"Created\":\"2013-10-31T18:39:46.763Z\",\"Updated\":\"2016-10-02T01:06:11.017Z\",\"PriceInRobux\":100,\"PriceInTickets\":null, \"Sales\":2763, \"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false, \"Remaining\":null, \"MinimumMembershipLevel\":0, \"ContentRatingTypeId\":0}")
        }
        else {
            res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
        }
    }
})

app.get("/v1/favorites/bundles/:id/count", (req, res) => {
    res.status(200).send(0)
})

app.get("/v1/favorites/users/:userid/bundles/:id/favorite", (req, res) => {
    res.status(200).send("null")
})

app.get("/v1/users/authenticated", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"id\": " + userId + ", \"name\": \"" + username + "\", \"displayName\": \"" + username + "\"}")
})

app.get("/v1/users/authenticated/app-launch-info", (_, res) => {
    res.status(200).send("{\"ageBracket\": 0, \"countryCode\": \"US\", \"isPremium\": false, \"id\": " + userId + ", \"name\": \"" + username + "\", \"displayName\": \"" + username + "\"}")
})

app.get("/v1/users/authenticated/roles", (_, res) => {
    res.status(200).send("{ \"roles\": [] }")
})

app.get("/v1/products/:id", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (filesystem.existsSync("./marketplace.json")) {
        var jsondata = JSON.parse(filesystem.readFileSync("./marketplace.json", "utf8"))
        var sent = false

        jsondata.forEach((product) => {
            if (req.params.id == product["id"]) {
                sent = true
                res.status(200).send("{\"assetName\":\"" + product["name"] + "\", \"price\": " + (product["robux"] != undefined ? product["robux"] : 0) + ", \"reason\": \"Success\", \"productId\": " + req.params.id + ", \"currency\": 1, \"assetId\":" + req.params.id + ", \"assetType\": \"" + translateAssetTypeIdToAssetType(product["assetType"]) + "\", \"assetTypeDisplayName\": \"" + translateAssetTypeIdToAssetType(product["assetType"]) + "\", \"assetIsWearable\": true, \"sellerName\": \"" + (product["creatorName"] != undefined ? product["creatorName"] : "ROBLOX") + "\", \"isMultiPrivateSale\": false}")
            }
        })
        if (sent == false) res.status(200).send("{\"assetName\":\"Stub Place/Product Name\", \"price\": 0, \"reason\": \"Success\", \"productId\": " + req.params.id + ", \"currency\": 1, \"assetId\":133293265, \"assetType\": \"TShirt\", \"assetTypeDisplayName\": \"T-Shirt\", \"assetIsWearable\": true, \"sellerName\": \"ROBLOX\", \"isMultiPrivateSale\": false}")
    }
    else {
        res.status(200).send("{\"assetName\":\"Stub Place/Product Name\", \"price\": 0, \"reason\": \"Success\", \"productId\": " + req.params.id + ", \"currency\": 1, \"assetId\":133293265, \"assetType\": \"TShirt\", \"assetTypeDisplayName\": \"T-Shirt\", \"assetIsWearable\": true, \"sellerName\": \"ROBLOX\", \"isMultiPrivateSale\": false}")
    }
})

app.get("/marketplace/productdetails", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (filesystem.existsSync("./marketplace.json")) {
        var jsondata = JSON.parse(filesystem.readFileSync("./marketplace.json"))
        var sent = false
        jsondata.forEach((asset) => {
            if (asset["id"] != undefined) {
                if (asset["id"] == req.query.productId) {
                    if (isNumeric(req.query.productId)) {
                        res.status(200).send("{\"TargetId\":" + req.query.productId + ", \"ProductType\":\"User Product\", \"AssetId\":" + req.query.productId + ", \"ProductId\":" + req.query.productId + ",\"Name\":\"" + ((asset["name"] != undefined) ? asset["name"] : "Stub Place/Product Name") + "\",\"Description\":\"" + ((asset["description"] != undefined) ? asset["description"].replace(new RegExp("\"", "g"), "\\\"").replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n") : "") + "\", \"AssetTypeId\":" + ((asset["assetType"] != undefined && typeof (asset["assetType"]) == "number") ? asset["assetType"] : "34") + ", \"Creator\": {\"Id\":" + (asset["creatorTargetId"] != undefined ? asset["creatorTargetId"] : userId) + ", \"Name\":\"" + (asset["creatorName"] != undefined ? asset["creatorName"] : username) + "\", \"CreatorType\":\"User\",\"CreatorTargetId\":" + (asset["creatorTargetId"] != undefined ? asset["creatorTargetId"] : userId) + "}, \"IconImageAssetId\":" + ((asset["imageId"] != undefined && typeof (asset["imageId"]) == "number") ? asset["imageId"] : "133293265") + ",\"Created\":\"2013-10-31T18:39:46.763Z\",\"Updated\":\"2016-10-02T01:06:11.017Z\",\"PriceInRobux\":" + ((asset["robux"] != undefined && asset["robux"] > -1) ? asset["robux"] : "0") + ",\"PriceInTickets\":null, \"Sales\":2763, \"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false, \"Remaining\":null, \"MinimumMembershipLevel\":0, \"ContentRatingTypeId\":0}")
                        sent = true
                        return
                    }
                    else {
                        res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
                        return
                    }
                }
            }
        })
        if (sent) return
        if (isNumeric(req.query.productId)) {
            res.status(200).send("{\"TargetId\":" + req.query.productId + ", \"ProductType\":\"User Product\", \"AssetId\":" + req.query.productId + ", \"ProductId\":" + req.query.productId + ",\"Name\":\"Stub Place/Product Name\",\"Description\":\"\\\"nah nah, also about the icon, this yo god?\\\"\", \"AssetTypeId\":34, \"Creator\": {\"Id\":" + userId + ", \"Name\":\"" + username + "\", \"CreatorType\":\"User\",\"CreatorTargetId\":" + userId + "}, \"IconImageAssetId\":133293265,\"Created\":\"2013-10-31T18:39:46.763Z\",\"Updated\":\"2016-10-02T01:06:11.017Z\",\"PriceInRobux\":100,\"PriceInTickets\":null, \"Sales\":2763, \"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false, \"Remaining\":null, \"MinimumMembershipLevel\":0, \"ContentRatingTypeId\":0}")
        }
        else {
            res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
        }
    }
    else {
        if (isNumeric(req.query.productId)) {
            res.status(200).send("{\"TargetId\":" + req.query.productId + ", \"ProductType\":\"User Product\", \"AssetId\":" + req.query.productId + ", \"ProductId\":" + req.query.productId + ",\"Name\":\"Stub Place/Product Name\",\"Description\":\"\\\"nah nah, also about the icon, this yo god?\\\"\", \"AssetTypeId\":34, \"Creator\": {\"Id\":" + userId + ", \"Name\":\"" + username + "\", \"CreatorType\":\"User\",\"CreatorTargetId\":" + userId + "}, \"IconImageAssetId\":133293265,\"Created\":\"2013-10-31T18:39:46.763Z\",\"Updated\":\"2016-10-02T01:06:11.017Z\",\"PriceInRobux\":100,\"PriceInTickets\":null, \"Sales\":2763, \"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false, \"Remaining\":null, \"MinimumMembershipLevel\":0, \"ContentRatingTypeId\":0}")
        }
        else {
            res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
        }
    }
})

app.get("/v2/assets/:id/details", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (filesystem.existsSync("./marketplace.json")) {
        var jsondata = JSON.parse(filesystem.readFileSync("./marketplace.json"))
        var sent = false
        jsondata.forEach((asset) => {
            if (asset["id"] != undefined) {
                if (asset["id"] == req.params.id) {
                    if (isNumeric(req.params.id)) {
                        res.status(200).send("{\"TargetId\":" + req.params.id + ", \"ProductType\":\"User Product\", \"AssetId\":" + req.params.id + ", \"ProductId\":" + req.params.id + ",\"Name\":\"" + ((asset["name"] != undefined) ? asset["name"] : "Stub Place/Product Name") + "\",\"Description\":\"" + ((asset["description"] != undefined) ? asset["description"].replace(new RegExp("\"", "g"), "\\\"").replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n") : "") + "\", \"AssetTypeId\":" + ((asset["assetType"] != undefined && typeof (asset["assetType"]) == "number") ? asset["assetType"] : "34") + ", \"Creator\": {\"Id\":" + (asset["creatorTargetId"] != undefined ? asset["creatorTargetId"] : userId) + ", \"Name\":\"" + (asset["creatorName"] != undefined ? asset["creatorName"] : username) + "\", \"CreatorType\":\"User\",\"CreatorTargetId\":" + (asset["creatorTargetId"] != undefined ? asset["creatorTargetId"] : userId) + "}, \"IconImageAssetId\":" + ((asset["imageId"] != undefined && typeof (asset["imageId"]) == "number") ? asset["imageId"] : "133293265") + ",\"Created\":\"2013-10-31T18:39:46.763Z\",\"Updated\":\"2016-10-02T01:06:11.017Z\",\"PriceInRobux\":" + ((asset["robux"] != undefined && asset["robux"] > -1) ? asset["robux"] : "0") + ",\"PriceInTickets\":null, \"Sales\":2763, \"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false, \"Remaining\":null, \"MinimumMembershipLevel\":0, \"ContentRatingTypeId\":0}")
                        sent = true
                        return
                    }
                    else {
                        res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
                        return
                    }
                }
            }
        })
        if (sent) return
        if (isNumeric(req.params.id)) {
            res.status(200).send("{\"TargetId\":" + req.params.id + ", \"ProductType\":\"User Product\", \"AssetId\":" + req.params.id + ", \"ProductId\":" + req.params.id + ",\"Name\":\"Stub Place/Product Name\",\"Description\":\"\\\"nah nah, also about the icon, this yo god?\\\"\", \"AssetTypeId\":34, \"Creator\": {\"Id\":" + userId + ", \"Name\":\"" + username + "\", \"CreatorType\":\"User\",\"CreatorTargetId\":" + userId + "}, \"IconImageAssetId\":133293265,\"Created\":\"2013-10-31T18:39:46.763Z\",\"Updated\":\"2016-10-02T01:06:11.017Z\",\"PriceInRobux\":100,\"PriceInTickets\":null, \"Sales\":2763, \"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false, \"Remaining\":null, \"MinimumMembershipLevel\":0, \"ContentRatingTypeId\":0}")
        }
        else {
            res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
        }
    }
    else {
        if (isNumeric(req.params.id)) {
            res.status(200).send("{\"TargetId\":" + req.params.id + ", \"ProductType\":\"User Product\", \"AssetId\":" + req.params.id + ", \"ProductId\":" + req.params.id + ",\"Name\":\"Stub Place/Product Name\",\"Description\":\"\\\"nah nah, also about the icon, this yo god?\\\"\", \"AssetTypeId\":34, \"Creator\": {\"Id\":" + userId + ", \"Name\":\"" + username + "\", \"CreatorType\":\"User\",\"CreatorTargetId\":" + userId + "}, \"IconImageAssetId\":133293265,\"Created\":\"2013-10-31T18:39:46.763Z\",\"Updated\":\"2016-10-02T01:06:11.017Z\",\"PriceInRobux\":100,\"PriceInTickets\":null, \"Sales\":2763, \"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false, \"Remaining\":null, \"MinimumMembershipLevel\":0, \"ContentRatingTypeId\":0}")
        }
        else {
            res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
        }
    }
})

app.get("/latency-measurements/get-servers-to-ping", (_, res) => {
    res.status(200).send("{\"servers\":[]}")
})

app.get("/ownership/hasasset", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/ownership/hasasset?userId=" + req.query.userId + "&assetId=" + req.query.assetId,
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var hasOwnedAsset = false
        if (enableOwnedAssets == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.trim() == "<OwnedAsset userId=" + req.query.userId + " AssetId=" + req.query.assetId + ">") {
                        hasOwnedAsset = true
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (hasOwnedAsset == true) {
                        res.status(200).send(true)
                    }
                    else {
                        res.status(200).send(false)
                    }
                }
                else {
                    res.status(200).send(false)
                }
            }
            else {
                res.status(200).send(false)
            }
        }
        else {
            res.status(200).send(false)
        }
    }
})

app.get("/Game/GamePass/GamePassHandler.ashx", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "text/plain")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: req.originalUrl,
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
        } catch {
            res.status(500).end()
        }
    }
    else {
        if (req.query.Action == "HasPass") {
            var verified = false
            var hasOwnedAsset = false
            if (enableOwnedAssets == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
                if (filesystem.existsSync(RBDFpath)) {
                    const stream = filesystem.createReadStream(RBDFpath)

                    const rl = readline.createInterface({
                        input: stream,
                        crlfDelay: Infinity
                    })

                    for await (const line of rl) {
                        if (line == "RBDF==") {
                            verified = true
                        }
                        else if (line.trim() == "<OwnedAsset userId=" + req.query.UserID + " AssetId=" + req.query.PassID + ">") {
                            hasOwnedAsset = true
                        }
                    }
                    stream.destroy()
                    rl.close()
                    if (verified == true) {
                        if (hasOwnedAsset == true) {
                            res.status(200).send("<Value Type=\"boolean\">true</Value>")
                        }
                        else {
                            res.status(200).send("<Value Type=\"boolean\">false</Value>")
                        }
                    }
                    else {
                        res.status(200).send("<Value Type=\"boolean\">false</Value>")
                    }
                }
                else {
                    res.status(200).send("<Value Type=\"boolean\">false</Value>")
                }
            }
            else {
                res.status(200).send("<Value Type=\"boolean\">false</Value>")
            }
        }
        else {
            console.log("\x1b[34m%s\x1b[0m", "<STUB> Unknown action: " + req.query.Action)
            res.status(200).send("<Value Type=\"Boolean\">false</Value>")
        }
    }
})

app.post("/marketplace/submitpurchase", (req, res) => {
    if (robux >= req.body["expectedUnitPrice"]) {
        lastProductId = req.body.productId
        robux = robux - req.body["expectedUnitPrice"]
        res.status(200).send("{ \"success\": true, \"status\": \"Bought\", \"receipt\": \"" + randomUUID() + "\" }")
    }
})

app.post("/marketplace/purchase", async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    // We must edit this two headers, otherwise the server will parse this incorrectly, thanks Roblox...
    req.headers["content-type"] = "application/json; charset=utf-8"
    req.headers["content-length"] = typeof (req.body) == "object" ? JSON.stringify(req.body).length : req.body.length
    if (joining) {
        var options = {
            "host": ip,
            "port": 80,
            "path": "/marketplace/purchase",
            "setDefaultHeaders": false,
            "headers": req.headers,
            "method": "POST"
        }
        var req1 = http.request(options, (res1) => {
            res1.setEncoding("utf-8")

            var result = ""
            res1.on("data", (chunk) => {
                result += chunk
            })
            res1.on("end", () => {
                if (JSON.parse(result)["success"]) {
                    robux = robux - req.body["purchasePrice"]
                    res.status(200).send(result)
                }
                else {
                    res.status(res1.statusCode).send(result)
                }
            })
        })
        req1.write(JSON.stringify(req.body))
        req1.end()
    } else {
        try {
            var userIdfromROBLOSECURITY = 0
            var verified = false
            var replacementtext = ""
            if (req.headers["cookie"] != undefined && req.headers["cookie"].includes(".ROBLOSECURITY=") == false) {
                res.status(401).send("{\"errors\": [{\"code\": 9002, \"subcode\": 0, \"message\": \"Authentication token is missing\"}]}")
                return
            }
            if (req.headers["cookie"] != undefined) {
                if (jwt.verify(req.headers["cookie"].slice(req.headers["cookie"].lastIndexOf("|_") + 2), secretKey, { algorithms: "HS256" })) {
                    var userjson = jwt.decode(req.headers["cookie"].slice(req.headers["cookie"].lastIndexOf("|_") + 2))

                    if (userjson["userid"] != undefined && typeof (userjson["userid"]) == "number") {
                        userIdfromROBLOSECURITY = userjson["userid"]
                    }
                    else {
                        res.status(401).send("{\"errors\":[{\"code\": 0, \"message\": \"Authorization has been denied for this request.\"}]}")
                        return
                    }
                } else {
                    res.status(401).send("{\"errors\":[{\"code\": 0, \"message\": \"Authorization has been denied for this request.\"}]}")
                    return
                }
            }
            else {
                res.status(401).send("{\"errors\":[{\"code\": 9002, \"subcode\": 0, \"message\": \"Authorization token is missing\"}]}")
                return
            }

            if (enableOwnedAssets == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
                if (debuglevel == 2 && verbose == true) {
                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Checking if " + RBDFpath + " exists...")
                }
                if (filesystem.existsSync(RBDFpath)) {
                    const stream = filesystem.createReadStream(RBDFpath)

                    const rl = readline.createInterface({
                        input: stream,
                        crlfDelay: Infinity
                    })

                    for await (const line of rl) {
                        if (line == "RBDF==") {
                            if (debuglevel == 2 && verbose == true) {
                                console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Text-format RBDF verified")
                            }
                            verified = true
                        }
                        else if (line == "<OwnedAsset userId=" + userIdfromROBLOSECURITY + " AssetId=" + req.body.productId + ">") {
                            replacementtext = line
                        }
                    }
                    stream.destroy()
                    rl.close()
                    if (verified == true) {
                        if (replacementtext != "") {
                            res.status(500).send("{\"success\": false, \"status\": \"AlreadyOwned\"}")
                            return
                        }
                        else {
                            filesystem.appendFileSync(RBDFpath, "<OwnedAsset userId=" + userIdfromROBLOSECURITY + " AssetId=" + req.body.productId + ">\r\n")
                        }

                    }
                    else {
                        res.status(500).end()
                    }
                }
                else {
                    filesystem.writeFileSync(RBDFpath, "RBDF==\r\n--This is a ReLive Datastore File! This is important if you want to save your datastore/badges/followers!\r\n\r\n")
                    filesystem.appendFileSync(RBDFpath, "<OwnedAsset userId=" + userIdfromROBLOSECURITY + " AssetId=" + req.body.productId + ">\r\n")
                }
                res.status(200).send("{\"success\": true, \"status\": \"Bought\", \"receipt\": \"" + randomUUID() + "\", \"message\":[]}")
                if (userIdfromROBLOSECURITY == userId) robux = robux - req.body["purchasePrice"]
            }
            else {
                res.status(200).send("{\"success\": true, \"status\": \"Bought\", \"receipt\": \"" + randomUUID() + "\", \"message\":[]}")
                if (userIdfromROBLOSECURITY == userId) robux = robux - req.body["purchasePrice"]
            }
        }
        catch (err) {
            if (verbose) console.log("\x1b[31m%s\x1b[0m", "<ERROR> Something went wrong while trying to make a purchase for " + req.ip + "! Please look in the error below for more details:\n" + err)
            res.status(500).send("{\"success\": false, \"status\": \"SomethingWentWrong\"}")
        }
    }
})

app.post("/marketplace/validatepurchase", (_, res) => {
    res.status(200).send("{\"playerId\": " + userId + ", \"placeId\": 1818, \"isValid\": true, \"productId\": " + lastProductId + "}")
})
app.get("/currency/balance", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"robux\": " + robux + ", \"tickets\": 0}")
})

app.get("/v1/name-description/games/:id", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")

    if (req.params.id > 0) {
        var found = false
        var found1 = false
        if (filesystem.existsSync("./gametemplates.json")) {
            var jsondata = JSON.parse("{\"data\": [" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]}")

            if (jsondata["data"].length > 0) {
                jsondata["data"].forEach((template) => {
                    if (template["universe"]["id"] == req.params.id) {
                        found1 = true
                        res.status(200).send("{\"data\": [{\"name\":\"" + template["universe"]["name"] + "\", \"description\":\"" + template["universe"]["description"] + "\", \"updateType\": null, \"languageCode\": \"en\"}]}")
                        return
                    }
                })
            }
            else {
                res.status(200).send("{\"data\": [{\"name\":\"ReLive Place\", \"description\":\"\", \"updateType\": null, \"languageCode\": \"en\"}]}")
            }
        }

        if (found1 == false) {
            if (filesystem.existsSync("./games.json")) {
                var jsondata = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

                if (jsondata.length > 0) {
                    jsondata.forEach((game) => {
                        if (game["id"] == req.params.id) {
                            found = true
                            res.status(200).send("{\"data\": [{\"name\":\"" + game["name"] + "\", \"description\":\"" + game["description"].replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") + "\", \"updateType\": null, \"languageCode\": \"en\"}]}")
                            return
                        }
                    })
                }
                else {
                    res.status(200).send("{\"data\": [{\"name\":\"ReLive Place\", \"description\":\"\", \"updateType\": null, \"languageCode\": \"en\"}]}")
                }
            }
            if (found == false) res.status(200).send("{\"data\": [{\"name\":\"ReLive Place\", \"description\":\"\", \"updateType\": null, \"languageCode\": \"en\"}]}")
        }
    }
    else {
        res.status(400).send("{\"errors\": [{ \"code\": 14, \"message\": \"Invalid game id\"}]}")
    }
})

app.get("/universes/get-universe-containing-place", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var found = false
    var found1 = false
    if (filesystem.existsSync("./gametemplates.json")) {
        var jsondata = JSON.parse("{\"data\": [" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]}")

        if (jsondata["data"].length > 0) {
            jsondata["data"].forEach((template) => {
                if (template["universe"]["rootPlaceId"] == req.query.placeId) {
                    found1 = true
                    res.status(200).send("{\"UniverseId\":" + template["universe"]["id"] + "}")
                    return
                }
            })
        }
        else {
            res.status(200).send("{\"UniverseId\":2}")
        }
    }

    if (found1 == false) {
        if (filesystem.existsSync("./games.json")) {
            var jsondata = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

            if (jsondata.length > 0) {
                jsondata.forEach((game) => {
                    if (game["rootPlaceId"] == req.query.placeId) {
                        found = true
                        res.status(200).send("{\"UniverseId\":" + game["id"] + "}")
                        return
                    }
                })
            }
            else {
                res.status(200).send("{\"UniverseId\":2}")
            }
        }
        if (found == false) res.status(200).send("{\"UniverseId\":2}")
    }
})

app.get("/v1.1/game-start-info/", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"gameAvatarType\":\"PlayerChoice\",\"allowCustomAnimations\":\"True\",\"universeAvatarCollisionType\":\"OuterBox\",\"universeAvatarBodyType\":\"Standard\",\"jointPositioningType\":\"ArtistIntent\",\"message\":\"\",\"universeAvatarAssetOverrides\":[],\"moderationStatus\":null}")
})

app.get("/studio/e.png", (_, res) => {
    res.status(200).end()
})

app.get("/pe", (_, res) => {
    res.status(200).end()
})

app.post("/studio/pbe", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{}")
})

app.post("/client/pbe", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{}")
})

app.post("/v1.1/Counters/:count", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{}")
})

app.post("/v1.0/SequenceStatistics/:stat", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{}")
})

app.post("/v1.0/MultiIncrement", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{}")
})

app.get("/ide/welcome", (_, res) => {
    if (filesystem.existsSync("./static/welcome.html")) {
        res.status(200).send(filesystem.readFileSync("./static/welcome.html", "utf8"));
    }
    else {
        res.status(200).send("<!DOCTYPE html><body><pre>This studio experience is brought to you by [REDACTED]</pre></body>")
    }
})
app.get("/Setting/QuietGet/ClientSharedSettings/", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{ \"StatsGatheringScriptUrl\": \"\", \"DFFlagLogAutoCamelCaseFixes\": \"True\" }")
})
app.get("/login/RequestAuth.ashx", (_, res) => {
    if (userId > 0) {
        res.status(200).send("https://www.reblox.zip/Login/Negotiate.ashx?suggest=SomeTicketThatDoesntCrash")
    }
    else {
        res.status(403).send("unauthenticated")
    }

})

app.get("/Login/Negotiate.ashx", (_, res) => {
    if (userId > 0) {
        res.setHeader("set-cookie", ".ROBLOSECURITY=_|WARNING:-DO-NOT-SHARE-THIS.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items.|_" + jwt.sign({ "username": username, "userid": userId }, secretKey, { algorithm: "HS256" }) + "; domain=.reblox.zip; path=/; expires=Tue, 10 Mar 2889 07:28:00 GMT; samesite=lax")
        res.setHeader("strict-transport-security", "max-age=31536000")
        if (debuglevel == 2 && verbose == true) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sent the client the ROBLOSECURITY cookie with the fake value with the expires date set to March 10, 2889")
        }
        res.status(200).end()
    }
    else {
        res.status(403).send("invalid ticket")
    }
})

app.post("/Login/Negotiate.ashx", (_, res) => {
    if (userId > 0) {
        res.setHeader("set-cookie", ".ROBLOSECURITY=_|WARNING:-DO-NOT-SHARE-THIS.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items.|_" + jwt.sign({ "username": username, "userid": userId }, secretKey, { algorithm: "HS256" }) + "; domain=.reblox.zip; path=/; expires=Tue, 10 Mar 2889 07:28:00 GMT; samesite=lax")
        res.setHeader("strict-transport-security", "max-age=31536000")
        if (debuglevel == 2 && verbose == true) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sent the client the ROBLOSECURITY cookie with the fake value with the expires date set to March 10, 2889")
        }
        res.status(200).end()
    }
    else {
        res.status(403).send("invalid ticket")
    }
})

app.get("/auth/negotiate", (_, res) => {
    if (userId > 0) {
        res.setHeader("set-cookie", ".ROBLOSECURITY=_|WARNING:-DO-NOT-SHARE-THIS.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items.|_" + jwt.sign({ "username": username, "userid": userId }, secretKey, { algorithm: "HS256" }) + "; domain=.reblox.zip; path=/; expires=Tue, 10 Mar 2889 07:28:00 GMT; samesite=lax")
        res.setHeader("strict-transport-security", "max-age=31536000")
        if (debuglevel == 2 && verbose == true) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sent the client the ROBLOSECURITY cookie with the fake value with the expires date set to March 10, 2889")
        }
        res.status(200).end()
    }
    else {
        res.status(403).send("invalid ticket")
    }
})

app.post("/auth/negotiate", (_, res) => {
    if (userId > 0) {
        res.setHeader("set-cookie", ".ROBLOSECURITY=_|WARNING:-DO-NOT-SHARE-THIS.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items.|_" + jwt.sign({ "username": username, "userid": userId }, secretKey, { algorithm: "HS256" }) + "; domain=.reblox.zip; path=/; expires=Tue, 10 Mar 2889 07:28:00 GMT; samesite=lax")
        res.setHeader("strict-transport-security", "max-age=31536000")
        if (debuglevel == 2 && verbose == true) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sent the client the ROBLOSECURITY cookie with the fake value with the expires date set to March 10, 2889")
        }
        res.status(200).end()
    }
    else {
        res.status(403).send("invalid ticket")
    }
})

app.post("/auth/invalidate", (_, res) => {
    res.status(200).end()
})

app.post("/auth/renew", (_, res) => {
    res.status(200).end()
})

app.post("/Game/MachineConfiguration.ashx", (_, res) => {
    res.status(200).end()
})

app.post("/game/validate-machine", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).json({success: true, message: ""})
})

app.get("/universes/validate-place-join", (_, res) => {
    res.status(200).send(true)
})
app.get("/groups/can-manage-games", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("[]")
})

app.get("/v0/groups/:gid/relationships", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"Groups\": [], \"FinalPage\": true}")
})

app.get("/v0/groups/:gid", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(404).send("{\"errors\": [{\"code\": 1, \"message\": \"Group is invalid or does not exist.\", \"userFacingMessage\": \"The group is invalid or does not exist.\"}]}") //STUB
})

app.get("/v1/player-policies-client", (_, res) => {
    res.status(200).send("{\"isSubjectToChinaPolicies\": false, \"arePaidRandomItemsRestricted\": false, \"isPaidItemTradingAllowed\": true, \"areAdsAllowed\": false}")
})
app.get("/v1/packages/:id/assets", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(404).send("{\"errors\":[{\"code\": 1, \"message\": \"Package assets are disabled.\"}]}") //STUB
})
app.get("/avatar-thumbnail/json", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"Url\":\"http://reblox.zip/Thumbs/Avatar.ashx\",\"Final\":true,\"SubstitutionType\":0}")
})

app.get("/asset-thumbnail/json", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"Url\":\"http://www.reblox.zip/Thumbs/GameIcon.ashx\",\"Final\":true,\"SubstitutionType\":0}")
})

app.get("/universal-app-configuration/v1/behaviors/app-patch/content", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(401).send("{\"message\": \"User cannot access given bundle.\"}")
})

app.get("/universal-app-configuration/v1/behaviors/app-policy/content", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"ChatHeaderSearch\": true, \"ChatPlayTogether\": true, \"GamePlayerCounts\": true, \"Notifications\": true, \"SearchBar\": true, \"GameReportingDisabled\": false, \"FriendFinder\": true, \"UseBottomBar\": true, \"ShowYoutubeAgeAlert\": false, \"ShowDisplayName\": true, \"CatalogReportingDisabled\": false, \"ShowVideoThumbnails\": true, \"EnableInGameHomeIcon\": false, \"EnableVoiceReportAbuseMenu\": true, \"EnablePremiumUserFeatures\": true, \"PlatformGroup\": \"Unknown\", \"RealNamesInDisplayNamesEnabled\": false, \"SystemBarPlacement\": \"Bottom\"}")
})

app.get("/universal-app-configuration/v1/behaviors/intl-auth-compliance/content", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"disableSignupCheckbox\": false}")
})
app.get("/v1/assets/:id/bundles", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    if (useAuth == true) {
        try {
            var options = {
                host: (proxyUrl != "" ? "catalog." + proxyUrl : "catalog.roblox.com"),
                port: 443,
                path: "/v1/assets/" + req.params.id + "/bundles",
                method: "GET"
            }

            https.get(options, (res1) => {
                var result = ""
                res1.setEncoding("utf8")
                res1.on("data", (chunk) => {
                    result += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(result)
                })
            })
        } catch {
            res.status(500).end()
        }
    }
    else {
        res.setHeader("content-type", "application/json; charset=utf-8")
        res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": []}")
    }
})

app.get("/v1/favorites/users/:userid/assets/:assetid/favorite", (req, res) => {
    res.setHeader("content-type", "application/json")
    res.status(200).send("null") //STUB
})

app.get("/v1/favorites/assets/:assetid/count", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json")
    res.status(200).send(0)
})

app.get("/marketplace/game-pass-product-info", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (filesystem.existsSync("./marketplace.json")) {
        var jsondata = JSON.parse(filesystem.readFileSync("./marketplace.json"))
        var sent = false
        jsondata.forEach((asset) => {
            if (asset["id"] != undefined) {
                if (asset["id"] == req.query.gamePassId) {
                    if (isNumeric(req.query.gamePassId)) {
                        res.status(200).send("{\"TargetId\":" + req.query.gamePassId + ", \"ProductType\":\"Game Pass\", \"AssetId\":" + req.query.gamePassId + ", \"ProductId\":" + req.query.gamePassId + ",\"Name\":\"" + ((asset["name"] != undefined) ? asset["name"] : "Stub Place/Product Name") + "\",\"Description\":\"" + ((asset["description"] != undefined) ? asset["description"].replace(new RegExp("\"", "g").replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\""), "\\\"") : "") + "\", \"AssetTypeId\":" + ((asset["assetType"] != undefined && typeof (asset["assetType"]) == "number") ? asset["assetType"] : "34") + ", \"Creator\": {\"Id\":" + (asset["creatorTargetId"] != undefined ? asset["creatorTargetId"] : userId) + ", \"Name\":\"" + (asset["creatorName"] != undefined ? asset["creatorName"] : username) + "\", \"CreatorType\":\"User\",\"CreatorTargetId\":" + (asset["creatorTargetId"] != undefined ? asset["creatorTargetId"] : userId) + "}, \"IconImageAssetId\":" + ((asset["imageId"] != undefined && typeof (asset["imageId"]) == "number") ? asset["imageId"] : "133293265") + ",\"Created\":\"2013-10-31T18:39:46.763Z\",\"Updated\":\"2016-10-02T01:06:11.017Z\",\"PriceInRobux\":" + ((asset["robux"] != undefined && asset["robux"] > -1) ? asset["robux"] : "0") + ",\"PriceInTickets\":null, \"Sales\":2763, \"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false, \"Remaining\":null, \"MinimumMembershipLevel\":0, \"ContentRatingTypeId\":0}")
                        sent = true
                    }
                    else {
                        res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
                    }
                }
            }
        })
        if (sent) return
        if (isNumeric(req.query.gamePassId)) {
            res.status(200).send("{\"TargetId\":" + req.query.gamePassId + ",\"ProductType\":\"Game Pass\", \"AssetId\":" + req.query.gamePassId + ", \"ProductId\": " + req.query.gamePassId + ", \"Name\":\"ReLive Stub Gamepass\", \"Description\":\"Get this for free blud\", \"AssetTypeId\":0,\"Creator\":{\"Id\":" + userId + ",\"Name\":\"" + username + "\",\"CreatorType\":\"User\"},\"IconImageAssetId\":133293265,\"Created\":\"2020-11-15T01:40:49.473Z\",\"Updated\":\"2020-11-15T18:51:09.11Z\", \"PriceInRobux\":0,\"PriceInTickets\":null,\"Sales\":0,\"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false,\"Remaining\":null,\"MinimumMembershipLevel\":0,\"ContentRatingTypeId\":0}")
        }
        else {
            res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
        }
    }
    else {
        if (isNumeric(req.query.gamePassId)) {
            res.status(200).send("{\"TargetId\":" + req.query.gamePassId + ",\"ProductType\":\"Game Pass\", \"AssetId\":" + req.query.gamePassId + ", \"ProductId\": " + req.query.gamePassId + ", \"Name\":\"ReLive Stub Gamepass\", \"Description\":\"Get this for free blud\", \"AssetTypeId\":0,\"Creator\":{\"Id\":" + userId + ",\"Name\":\"" + username + "\",\"CreatorType\":\"User\"},\"IconImageAssetId\":133293265,\"Created\":\"2020-11-15T01:40:49.473Z\",\"Updated\":\"2020-11-15T18:51:09.11Z\", \"PriceInRobux\":0,\"PriceInTickets\":null,\"Sales\":0,\"IsNew\":false,\"IsForSale\":true,\"IsPublicDomain\":false,\"IsLimited\":false,\"IsLimitedUnique\":false,\"Remaining\":null,\"MinimumMembershipLevel\":0,\"ContentRatingTypeId\":0}")
        }
        else {
            res.status(404).send("{\"errors\":[{\"code\":404,\"Message\":\"NotFound\"}]")
        }
    }
})

app.get("/users/friends/list-json", (req, res) => {
    res.status(200).send("{\"UserId\":" + req.query.userId + ", \"TotalFriends\": 0, \"CurrentPage\":" + req.query.currentPage + ", \"PageSize\": 0, \"TotalPages\": 0, \"FriendsType\": \"" + req.query.friendsType + "\", \"Friends\": []}")
})

app.post("/v1/favorites/users/:uid/assets/:assetid/favorite", (_, res) => {
    res.setHeader("cache-control", "no-cache")

    res.status(200).send("{}") //STUB
})

app.delete("/v1/favorites/users/:uid/assets/:assetid/favorite", (_, res) => {
    res.setHeader("cache-control", "no-cache")

    res.status(200).send("{}") //STUB
})

app.get("/v2/get-user-conversations", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("[]")
})

app.get("/asset-thumbnail/image", (req, res) => {
    try {
        res.setHeader("cache-control", "no-cache")
        var assetfound = false
        if (isNumeric(req.query.assetId)) {
            if (verbose) {
                console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + req.query.assetId + " from Roblox server/file (Image)")
            }
            filesystem.readdirSync(assetfolder).forEach(file => {
                var splitted = file.split('.')
                if (splitted[0] == req.query.assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                    res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                    res.status(200).send(filesystem.readFileSync(assetfolder + "/" + file))
                    assetfound = true
                    return
                }
            })
            assetPackList.forEach((pathAsset) => {
                if (assetfound == false) {
                    filesystem.readdirSync(pathAsset).forEach(file => {
                        var splitted = file.split('.')
                        if (splitted[0] == req.query.assetId.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                            res.setHeader("Content-disposition", "attachment; filename=\"" + file + "\"")
                            res.status(200).send(filesystem.readFileSync(pathAsset + "/" + file))
                            assetfound = true
                            return
                        }
                    })
                }
            })
            if (assetfound == false) {
                if (isInternetAvailable == true) {
                    var options1 = {
                        host: (proxyUrl != "" ? 'thumbnails.' + proxyUrl : 'thumbnails.roblox.com'),
                        port: 443,
                        path: '/v1/assets?assetIds=' + req.query.assetId + '&returnPolicy=PlaceHolder&size=' + req.query.width + 'x' + req.query.height + '&format=' + req.query.format,
                        method: "GET"
                    }
                    var infoiresult = ""
                    https.get(options1, (res2) => {

                        res2.setEncoding("utf8")
                        res2.on("data", (chunk) => {
                            infoiresult += chunk
                        })
                        res2.on("end", () => {
                            var jsoninfo1 = JSON.parse(infoiresult)
                            var options2 = {
                                host: 'tr.rbxcdn.com',
                                port: 443,
                                path: jsoninfo1["data"][0]["imageUrl"].toString().slice(21),
                                method: "GET",
                                headers: {
                                    "User-Agent": "RobloxStudio/WinInet"
                                }
                            }
                            https.get(options2, (res3) => {

                                var data = [], output
                                if (res3.headers["content-encoding"] == 'gzip') {
                                    if (verbose) {
                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + req.query.assetId + " from Roblox server (Image) [gzip compression]")
                                    }
                                    var gzip = zlib.createGunzip()
                                    res3.pipe(gzip)
                                    output = gzip
                                }
                                else if (res3.headers["content-encoding"] == 'deflate') {
                                    if (verbose) {
                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + req.query.assetId + " from Roblox server (Image) [deflate compression]")
                                    }
                                    var deflate = zlib.createDeflate()
                                    res3.pipe(deflate)
                                    output = deflate
                                }
                                else {
                                    if (verbose) {
                                        console.log("\x1b[34m%s\x1b[0m", "<INFO> Getting " + req.query.assetId + " from Roblox server (Image)")
                                    }
                                    output = res3
                                }
                                output.on("data", (chunk) => {
                                    data.push(chunk)
                                })
                                output.on("end", () => {
                                    var buffer = Buffer.concat(data)
                                    res.setHeader("Content-disposition", "attachment; filename=\"" + req.query.assetId + "." + req.query.format + "\"")
                                    res.status(200).send(buffer)
                                    assetfound = true
                                })
                            })
                        })
                    })
                } else {
                    res.status(404).end()
                }
            }
            else {
                res.status(500).end()
            }

        }
    } catch {
        res.status(404).end()
    }
})
app.get("/UploadMedia/PostImage.aspx", (_, res) => {
    res.status(200).send("Caught you screenshotting ;)")
})
app.get("/gameicon.png", (_, res) => {
    res.setHeader("Content-disposition", "attachment; filename=\"gameicon.png\"")
    res.status(200).send(filesystem.readFileSync(assetfolder + "/gameicon.png"))
})
app.get("/v1/user/studiodata", (req, res) => {
    //STUB
    res.status(200).send("{}")
})

app.get("/v1/universes/multiget", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    var games = (filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json") : "[]")
    var gamesjson = JSON.parse(games)

    if (gamesjson.length > 0) {
        var found = false
        var ids = req.query.ids
        var result = ""
        gamesjson.forEach((game) => {
            if (ids.includes(game["id"].toString())) {
                result += "{\"id\": " + game["id"] + ", \"name\": \"" + game["name"] + "\", \"description\": \"" + game["description"].replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") + "\", \"isArchived\": " + game["isArchived"] + ", \"rootPlaceId\": " + game["rootPlaceId"] + ", \"isActive\": " + game["isActive"] + ", \"privacyType\": \"" + game["privacyType"] + "\", \"creatorType\": \"" + game["creatorType"] + "\", \"creatorTargetId\": " + game["creatorTargetId"] + ", \"creatorName\": \"" + game["creatorName"] + "\", \"created\": \"" + game["created"] + "\", \"updated\": \"" + game["updated"] + "\"},"
                found = true
            }
        })
        if (found == false) res.status(200).send("{\"data\": []}"); else res.status(200).send("{\"data\": [" + result.slice(0, result.length - 1) + "]}")
    }
    else {
        res.status(200).send("{\"data\": []}")
    }
})

app.get("/v1/universes/:id", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    var games = (filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json") : "[]")
    var gamesjson = JSON.parse(games)
    var templates = (filesystem.existsSync("./gametemplates.json") ? filesystem.readFileSync("./gametemplates.json") : "[]")
    var templatesjson = JSON.parse("[" + templates + "]")
    var found = false
    var found1 = false
    if (gamesjson.length > 0) {

        gamesjson.forEach((game) => {
            if (req.params.id == game["id"]) {
                res.status(200).send("{\"id\": " + game["id"] + ", \"name\": \"" + game["name"] + "\", \"description\": \"" + game["description"].replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") + "\", \"isArchived\": " + game["isArchived"] + ", \"rootPlaceId\": " + game["rootPlaceId"] + ", \"isActive\": " + game["isActive"] + ", \"privacyType\": \"" + game["privacyType"] + "\", \"creatorType\": \"" + game["creatorType"] + "\", \"creatorTargetId\": " + game["creatorTargetId"] + ", \"creatorName\": \"" + game["creatorName"] + "\", \"created\": \"" + game["created"] + "\", \"updated\": \"" + game["updated"] + "\"}")
                found = true
                return
            }
        })
        if (found == false) {
            if (templatesjson.length > 0) {
                templatesjson.forEach((game) => {
                    if (req.params.id == game["universe"]["id"]) {
                        res.status(200).send("{\"id\": " + game["universe"]["id"] + ", \"name\": \"" + game["universe"]["name"] + "\", \"description\": \"" + game["universe"]["description"].replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") + "\", \"isArchived\": " + game["universe"]["isArchived"] + ", \"rootPlaceId\": " + game["universe"]["rootPlaceId"] + ", \"isActive\": " + game["universe"]["isActive"] + ", \"privacyType\": \"" + game["universe"]["privacyType"] + "\", \"creatorType\": \"" + game["universe"]["creatorType"] + "\", \"creatorTargetId\": " + game["universe"]["creatorTargetId"] + ", \"creatorName\": \"" + game["universe"]["creatorName"] + "\", \"created\": \"" + game["universe"]["created"] + "\", \"updated\": \"" + game["universe"]["updated"] + "\"}")
                        found1 = true
                        return
                    }
                })
                if (found1 == false) res.status(400).send("{\"errors\": [{\"code\": 1, \"message\": \"The universe does not exist.\", \"field\": \"universeId\"}]}");
            }
            else {
                res.status(400).send("{\"errors\": [{\"code\": 1, \"message\": \"The universe does not exist.\", \"field\": \"universeId\"}]}")
            }
        }
    }
    else {
        if (templatesjson.length > 0) {
            templatesjson.forEach((game) => {
                if (req.params.id == game["universe"]["id"]) {
                    res.status(200).send("{\"id\": " + game["universe"]["id"] + ", \"name\": \"" + game["universe"]["name"] + "\", \"description\": \"" + game["universe"]["description"].replace(new RegExp("\r\n", "g"), "\\r\\n").replace(new RegExp("\n", "g"), "\\n").replace(new RegExp("\"", "g"), "\\\"") + "\", \"isArchived\": " + game["universe"]["isArchived"] + ", \"rootPlaceId\": " + game["universe"]["rootPlaceId"] + ", \"isActive\": " + game["universe"]["isActive"] + ", \"privacyType\": \"" + game["universe"]["privacyType"] + "\", \"creatorType\": \"" + game["universe"]["creatorType"] + "\", \"creatorTargetId\": " + game["universe"]["creatorTargetId"] + ", \"creatorName\": \"" + game["universe"]["creatorName"] + "\", \"created\": \"" + game["universe"]["created"] + "\", \"updated\": \"" + game["universe"]["updated"] + "\"}")
                    found1 = true
                    return
                }
            })
            if (found1 == false) res.status(400).send("{\"errors\": [{\"code\": 1, \"message\": \"The universe does not exist.\", \"field\": \"universeId\"}]}");
        }
        else {
            res.status(400).send("{\"errors\": [{\"code\": 1, \"message\": \"The universe does not exist.\", \"field\": \"universeId\"}]}")
        }
    }

})

app.get("/My/Places.aspx", (_, res) => {
    //STUB
    if (filesystem.existsSync("./static/welcome.html")) {
        res.status(200).send(filesystem.readFileSync("./static/welcome.html", "utf8"));
    }
    else {
        res.status(200).send("<!DOCTYPE html><body><pre>This studio experience is brought to you by [REDACTED]</pre></body>")
    }
})

app.get("/My/Places.aspx&version=:version", (_, res) => {
    //STUB
    if (filesystem.existsSync("./static/welcome.html")) {
        res.status(200).send(filesystem.readFileSync("./static/welcome.html", "utf8"));
    }
    else {
        res.status(200).send("<!DOCTYPE html><body><pre>This studio experience is brought to you by [REDACTED]</pre></body>")
    }
})

app.get("/IDE/images/:file", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    var pathcheck = path.resolve(req.params.file)

    if (pathcheck.startsWith(__dirname)) {
        if (filesystem.existsSync("./static/images/" + req.params.file)) {
            res.status(200).send(filesystem.readFileSync("./static/images/" + req.params.file))
        }
        else {
            res.status(200).end()
        }
    }
})

app.get("/IDE/scripts/:file", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    var pathcheck = path.resolve(req.params.file)

    if (pathcheck.startsWith(__dirname)) {
        if (filesystem.existsSync("./static/scripts/" + req.params.file)) {
            res.setHeader("content-type", "text/javascript")
            res.status(200).send(filesystem.readFileSync("./static/scripts/" + req.params.file))
        }
        else {
            res.status(200).end()
        }
    }
})

app.get("/IDE/ClientToolbox.aspx", (_, res) => {
    //STUB (if you wanna add actual toolbox, you can)
    res.setHeader("cache-control", "no-cache")
    if (useOldToolbox) {
        res.status(200).send("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"UTF-8\"></head><body><select><option value=\"images\">Decals</option><option value=\"default\" selected=\"selected\">Models</option><option value=\"setup\">ROBLOX Sets</option></select><input type=\"text\" id=\"searchtext\"><br><h2>*insert toolbox here*</h2></body></html>")
    }
    else {
        if (filesystem.existsSync("./static/ClientToolbox.html")) {
            res.status(200).send(filesystem.readFileSync("./static/ClientToolbox.html", "utf8"))
        }
        else {
            res.status(200).end()
        }
    }
})

app.get("/Setting/QuietGet/ClientAppSettings/", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (filesystem.existsSync("./ClientAppSettings.json")) {
        res.status(200).send(filesystem.readFileSync("./ClientAppSettings.json", "utf-8").replace(new RegExp("{id}", "g"), userId))
    }
    else {
        res.status(200).send("{}")
    }
})

app.get("/Setting/QuietGet/RCCService/", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (filesystem.existsSync("./ClientAppSettings.json")) {
        res.status(200).send(filesystem.readFileSync("./ClientAppSettings.json", "utf-8").replace(new RegExp("{id}", "g"), userId))
    }
    else {
        res.status(200).send("{}")
    }
})

app.get("/v2/settings/application/PCDesktopClient", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (filesystem.existsSync("./ClientAppSettings.json")) {
        res.status(200).send("{\"applicationSettings\":" + filesystem.readFileSync("./ClientAppSettings.json", "utf-8").replace(new RegExp("{id}", "g"), userId) + "}")
    }
    else {
        res.status(200).send("{\"applicationSettings\": {}}")
    }
})

app.get("/v1/settings/application", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (filesystem.existsSync("./ClientAppSettings.json")) {
        res.status(200).send("{\"applicationSettings\":" + filesystem.readFileSync("./ClientAppSettings.json", "utf-8").replace(new RegExp("{id}", "g"), userId) + "}")
    }
    else {
        res.status(200).send("{\"applicationSettings\": {}}")
    }
})

app.get("/v1/settings/universe/:id", (_, res) => {
    res.status(200).send("{\"isUniverseEnabledForVoice\": false, \"isUniverseEnabledForAvatarVideo\": false, \"isChatGroupsApiEnabled\": false}") //STUB
})

app.post("/presence/register-game-presence", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{}")
})

app.post("/presence/register-absence", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{}")
})
app.post("/v1/presence/users", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"userPresences\": []}")
})

app.post("/v1//presence/users", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"userPresences\": []}")
})

app.get("/v2/settings/application/PCStudioApp", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (filesystem.existsSync("./ClientAppSettings.json")) {
        res.status(200).send("{\"applicationSettings\":" + filesystem.readFileSync("./ClientAppSettings.json", "utf-8").replace(new RegExp("{id}", "g"), userId) + "}")
    }
    else {
        res.status(200).send("{\"applicationSettings\": {}}")
    }
})

app.post("/v1/authentication-ticket/redeem", (_, res) => {
    res.status(200).end()
})

app.get("/oauth/.well-known/openid-configuration", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (filesystem.existsSync("./openid-configuration.json")) {
        res.status(200).send(filesystem.readFileSync("./openid-configuration.json", "utf8"))
    }
    else {
        res.status(200).send("{}")
    }
})

app.get("/Setting/QuietGet/StudioAppSettings/", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (filesystem.existsSync("./ClientAppSettings.json")) {
        res.status(200).send(filesystem.readFileSync("./ClientAppSettings.json", "utf-8").replace(new RegExp("{id}", "g"), userId))
    }
    else {
        res.status(200).send("{}")
    }
})

app.get("/universes/:id/game-start-info", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"r15Morphing\": false}")
})
app.get("/game/logout.aspx", (_, res) => {
    res.status(200).end()
})
app.get("/Game/JoinRate.ashx", (_, res) => {
    res.status(200).end()
})

app.get("/Game/ClientPresence.ashx", (_, res) => {
    res.status(200).end()
})

app.post("/Game/ClientPresence.ashx", (_, res) => {
    res.status(200).end()
})
app.post("/game/report-stats", (_, res) => {
    res.status(200).end()
})

app.post("/user/multi-following-exists", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"followings\": []}") //STUB for now
})
app.post("/client-status/set", (_, res) => {
    res.status(200).send("true")
})
app.post("/v1/user/studiodata", (req, res) => {
    //IDK how this work, so leaving it stub
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{}")
})

app.get("/asset-gameicon/multiget", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")

    if (typeof (req.query.universeId) == "string") {
        if (filesystem.existsSync("./games.json")) {
            var json = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

            var found = false
            json.forEach((game) => {
                if (game["id"] == req.query.universeId) {
                    found = true
                    if (filesystem.existsSync("./icons/" + game["rootPlaceId"] + ".png")) {
                        res.status(200).send("[{\"Url\": \"http://www.reblox.zip/Thumbs/GameIcon.ashx?assetId=" + game["rootPlaceId"] + "&width=700&height=700&fmt=png\", \"Final\": true}]")
                    }
                    else {
                        res.status(200).send("[{\"Url\": \"http://reblox.zip/v1/asset/?id=133293265\", \"Final\": true}]")
                    }
                    return
                }
            })

            if (found == false) {
                res.status(200).send("[{\"Url\": \"http://reblox.zip/v1/asset/?id=133293265\", \"Final\": true}]")
            }
        }
        else {
            res.status(200).send("[{\"Url\": \"http://reblox.zip/v1/asset/?id=133293265\", \"Final\": true}]")
        }
    }
    else {
        var complete = ""
        var json = JSON.parse(filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]")
        if (req.query.universeId != undefined) {
            for (var i = 0; i < req.query.universeId.length; i++) {
                if (i == req.query.universeId.length - 1) {
                    if (filesystem.existsSync("./games.json")) {
                        var found = false
                        json.forEach((game) => {
                            if (game["id"] == req.query.universeId[i]) {
                                if (filesystem.existsSync("./icons/" + game["rootPlaceId"] + ".png")) {
                                    found = true
                                    complete += "{\"Url\": \"http://www.reblox.zip/Thumbs/GameIcon.ashx?assetId=" + game["rootPlaceId"] + "&width=512&height=512fmt=png\", \"Final\": true}"
                                }
                                return
                            }
                        })

                        if (found == false) {
                            if (filesystem.existsSync("./gametemplates.json")) {
                                var json1 = JSON.parse("[" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]")
                                var found1 = false
                                json1.forEach((game) => {
                                    if (game["universe"]["id"] == req.query.universeId[i]) {
                                        found1 = true
                                        complete += "{\"Url\": \"http://www.reblox.zip/Thumbs/GameIcon.ashx?assetId=" + game["universe"]["rootPlaceId"] + "&width=512&height=512&fmt=png\", \"Final\": true}"
                                        return
                                    }
                                })

                                if (found1 == false) {
                                    complete += "{\"Url\": \"http://reblox.zip/v1/asset/?id=133293265\", \"Final\": true}"
                                }
                            }
                            else {
                                complete += "{\"Url\": \"http://reblox.zip/v1/asset/?id=133293265\", \"Final\": true}"
                            }
                        }
                    }
                    else {
                        if (filesystem.existsSync("./gametemplates.json")) {
                            var json1 = JSON.parse("[" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]")
                            var found1 = false
                            json1.forEach((game) => {
                                if (game["universe"]["id"] == req.query.universeId[i]) {
                                    found1 = true
                                    complete += "{\"Url\": \"http://www.reblox.zip/Thumbs/GameIcon.ashx?assetId=" + game["universe"]["rootPlaceId"] + "&width=512&height=512&fmt=png\", \"Final\": true}"
                                    return
                                }
                            })

                            if (found1 == false) {
                                complete += "{\"Url\": \"http://reblox.zip/v1/asset/?id=133293265\", \"Final\": true}"
                            }
                        }
                        else {
                            complete += "{\"Url\": \"http://reblox.zip/v1/asset/?id=133293265\", \"Final\": true}"
                        }
                    }
                }
                else {
                    if (filesystem.existsSync("./games.json")) {
                        var found = false
                        json.forEach((game) => {
                            if (game["id"] == req.query.universeId[i]) {
                                if (filesystem.existsSync("./icons/" + game["rootPlaceId"] + ".png")) {
                                    found = true
                                    complete += "{\"Url\": \"http://www.reblox.zip/Thumbs/GameIcon.ashx?assetId=" + game["rootPlaceId"] + "&width=512&height=512&fmt=png\", \"Final\": true}, "
                                }
                                return
                            }
                        })

                        if (found == false) {
                            if (filesystem.existsSync("./gametemplates.json")) {
                                var json1 = JSON.parse("[" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]")
                                var found1 = false
                                json1.forEach((game) => {
                                    if (game["universe"]["id"] == req.query.universeId[i]) {
                                        found1 = true
                                        complete += "{\"Url\": \"http://www.reblox.zip/Thumbs/GameIcon.ashx?assetId=" + game["universe"]["rootPlaceId"] + "&width=512&height=512&fmt=png\", \"Final\": true}, "
                                        return
                                    }
                                })

                                if (found1 == false) {
                                    complete += "{\"Url\": \"http://reblox.zip/v1/asset/?id=133293265\", \"Final\": true}, "
                                }
                            }
                            else {
                                complete += "{\"Url\": \"http://reblox.zip/v1/asset/?id=133293265\", \"Final\": true}, "
                            }
                        }
                    }
                    else {
                        if (filesystem.existsSync("./gametemplates.json")) {
                            var json1 = JSON.parse("[" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]")
                            var found1 = false
                            json1.forEach((game) => {
                                if (game["universe"]["id"] == req.query.universeId[i]) {
                                    found1 = true
                                    complete += "{\"Url\": \"http://www.reblox.zip/Thumbs/GameIcon.ashx?assetId=" + game["universe"]["rootPlaceId"] + "&width=512&height=512&fmt=png\", \"Final\": true}, "
                                    return
                                }
                            })

                            if (found1 == false) {
                                complete += "{\"Url\": \"http://reblox.zip/v1/asset/?id=133293265\", \"Final\": true}, "
                            }
                        }
                        else {
                            complete += "{\"Url\": \"http://reblox.zip/v1/asset/?id=133293265\", \"Final\": true}, "
                        }
                    }
                }
            }
        }
        res.status(200).send("[" + complete + "]")
    }
})

app.post("/Analytics/LogFile.ashx", (_, res) => {
    res.status(200).end()
})
app.get("/v1/games/icons", (req, res) => {
    res.setHeader("cache-control", "no-cache")

    if (isRobloxAvailable) {
        var idsplitted = req.query.universeIds.split(",")
        var edit = ""
        var idneeded = []
        var placeidneeded = []
        var gamesjson = filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]"
        var templatesjson = filesystem.existsSync("./gametemplates.json") ? ("[" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]") : "[]"
        var templatesjsonparsed = JSON.parse(templatesjson)

        idsplitted.forEach((id) => {
            filesystem.readdirSync(assetfolder).forEach(file => {
                var splitted = file.split('.')

                if (templatesjsonparsed.length > 0) {
                    templatesjsonparsed.forEach((template) => {
                        if (template["universe"]["id"] == id) {
                            if (splitted[0] == id.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                                idneeded.push(id)
                                placeidneeded.push(template["universe"]["rootPlaceId"])
                            }
                        }
                    })
                }
            })
            assetPackList.forEach((pathAsset) => {
                filesystem.readdirSync(pathAsset).forEach(file => {
                    var splitted = file.split('.')

                    if (templatesjsonparsed.length > 0) {
                        templatesjsonparsed.forEach((template) => {
                            if (template["universe"]["id"] == id) {
                                if (splitted[0] == id.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                                    idneeded.push(id)
                                    placeidneeded.push(template["universe"]["rootPlaceId"])
                                }
                            }
                        })
                    }
                })
            })
            filesystem.readdirSync("./icons").forEach(file => {
                var splitted = file.split('.')

                if (templatesjsonparsed.length > 0) {
                    templatesjsonparsed.forEach((template) => {
                        if (template["universe"]["id"] == id) {
                            if (splitted[0] == id.toString().trim() && (file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg") || file.endsWith(".bmp"))) {
                                idneeded.push(id)
                                placeidneeded.push(template["universe"]["rootPlaceId"])
                            }
                        }
                    })
                }

            })
        })
        var options = {
            host: (proxyUrl != "" ? "thumbnails." + proxyUrl : "thumbnails.roblox.com"),
            port: 443,
            path: (req.get("host") + req.originalUrl).replace(new RegExp("thumbnails.reblox.zip", "g"), "").replace("AutoGenerated", "PlaceHolder"),
            method: "GET"
        }

        https.get(options, (res1) => {
            var jsondata = ""
            res1.setEncoding("utf8")
            res1.on("data", (chunk) => {
                jsondata += chunk
            })
            res1.on("end", () => {

                var jsonparsed = JSON.parse(jsondata)
                var gamesjsonparsed = JSON.parse(gamesjson)
                if (jsonparsed["data"].length > 0) {
                    jsonparsed["data"].forEach((imageData) => {
                        for (var i = 0; i < idneeded.length; i++) {
                            if (imageData["targetId"] == idneeded[i]) {
                                imageData["imageUrl"] = "http://www.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + placeidneeded[i]
                            }
                        }
                        if (gamesjsonparsed.length > 0) {
                            gamesjsonparsed.forEach((game) => {
                                if (imageData["targetId"] == game["id"]) {
                                    if (filesystem.existsSync("./icons/" + game["rootPlaceId"] + ".png") || filesystem.existsSync("./icons/" + game["rootPlaceId"] + ".jpg") || filesystem.existsSync("./icons/" + game["rootPlaceId"] + ".jpeg")) imageData["imageUrl"] = "http://www.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + game["rootPlaceId"]
                                }
                            })
                        }
                    })

                    var recompiledJSON = JSON.stringify(jsonparsed)
                    res.status(200).send(recompiledJSON)

                }
                else {
                    res.status(200).send(jsondata)
                }
            })
        })
    }
    else {
        var idsplitted = req.query.universeIds.split(',')
        var edit = ""

        if (filesystem.existsSync("./gametemplates.json")) {
            var json = "{\"data\":[" + filesystem.readFileSync("./gametemplates.json", "utf8") + "]}"

            var jsonparsed = JSON.parse(json)

            idsplitted.forEach((id) => {
                var inserted = false
                if (jsonparsed["data"].length > 0) {
                    jsonparsed["data"].forEach((template) => {
                        if (template["universe"]["id"] == id) {
                            inserted = true
                            if (idsplitted[idsplitted.length - 1] == id) {
                                edit += "{\"targetId\":" + id + ",\"State\":\"Completed\",\"imageUrl\":\"http://www.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + template["universe"]["rootPlaceId"] + "&wd=700&ht=700&fmt=png\", \"version\":\"TN3\"}"
                            }
                            else {
                                edit += "{\"targetId\":" + id + ",\"State\":\"Completed\",\"imageUrl\":\"http://www.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + template["universe"]["rootPlaceId"] + "&wd=700&ht=700&fmt=png\", \"version\":\"TN3\"}, "
                            }
                        }
                    })
                }
                if (inserted == false) {
                    if (idsplitted[idsplitted.length - 1] == id) {
                        edit += "{\"targetId\":" + id + ",\"State\":\"Completed\",\"imageUrl\":\"http://www.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + id + "&wd=700&ht=700&fmt=png\", \"version\":\"TN3\"}"
                    }
                    else {
                        edit += "{\"targetId\":" + id + ",\"State\":\"Completed\",\"imageUrl\":\"http://www.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + id + "&wd=700&ht=700&fmt=png\", \"version\":\"TN3\"}, "
                    }
                }
            })

        }
        else {
            if (idsplitted[idsplitted.length - 1] == id) {
                edit += "{\"targetId\":" + id + ",\"State\":\"Completed\",\"imageUrl\":\"http://www.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + id + "&wd=700&ht=700&fmt=png\", \"version\":\"TN3\"}"
            }
            else {
                edit += "{\"targetId\":" + id + ",\"State\":\"Completed\",\"imageUrl\":\"http://www.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + id + "&wd=700&ht=700&fmt=png\", \"version\":\"TN3\"}, "
            }
        }

        res.status(200).send("{\"data\":[" + edit + "]}")
    }
})

app.post("/v1/games/:id/icon", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var games = filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]"
    var gamesjson = JSON.parse(games)
    if (gamesjson.length > 0) {
        var found = false
        gamesjson.forEach((game) => {
            if (game["id"] == req.params.id) {
                found = true
                var rawtext = Buffer.from(req.body).toString("hex")
                var splittedraw = rawtext.split(Buffer.from('name="request.files"\r\n\r\n', "utf8").toString("hex"))

                if (filesystem.existsSync("./icons/" + game["rootPlaceId"] + ".png")) filesystem.unlinkSync("./icons/" + game["rootPlaceId"] + ".png");
                filesystem.writeFileSync("./icons/" + game["rootPlaceId"] + ".png", Buffer.from(splittedraw[1], "hex"))
                res.status(200).send("{\"targetId\": " + game["rootPlaceId"] + "}")
                return
            }
        })
        if (found == false) res.status(200).send("{\"targetId\": 1818}")
    }
    else {
        res.status(200).send("{\"targetId\": 1818}")
    }
})

app.get("/v1/games/:id/media", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"data\":[]}") //STUB
})

app.get("/v1/games/list", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"games\":[], \"suggestedKeyword\": \"\", \"correctedKeyword\": \"\", \"filteredKeyword\": \"\", \"hasMoreRows\": false, \"nextPageExclusiveStartId\": 0, \"featuredSearchUniverseId\": 0, \"emphasis\": false, \"cutOffIndex\": 0, \"algorithm\": \"\", \"algorithmQueryType\": \"\", \"suggestionAlgorithm\": \"\", \"relatedGames\": []}")
})

app.post("/discovery-api/omni-recommendation", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"pageType\": \"Home\", \"requestId\": \"" + randomUUID() + "\", \"sorts\": [{\"topic\": \"Official Games\", \"topicId\": 100000000, \"treatmentType\": \"Carousel\", \"officialList\": []}], \"sortsRefreshInterval\": 43200, \"contentMetadata\": {\"Game\": {}, \"CatalogAsset\": {}, \"CatalogBundle\": {}, \"RecommendedFriend\": {}}}")
})

app.get("/v2/multi-get-latest-messages", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    res.status(200).send("{\"conversationIds\": [], \"pageSize\": 0}")
})

app.get("/v1/games/sorts", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (typeof (req.query.gameSortsContext) == "string") {
        var Repath = path.resolve(req.query.gameSortsContext)

        if (Repath.startsWith(__dirname)) {
            if (filesystem.existsSync("./sorts/" + req.query.gameSortsContext + ".json")) {
                res.status(200).send(filesystem.readFileSync("./sorts/" + req.query.gameSortsContext + ".json"))
            }
            else {
                res.status(200).send("{\"sorts\": [], \"gameSortStyle\":null}")
            }
        }
        else {
            res.status(400).send("{\"errors\":[{\"code\": 3, \"message\": \"The request format is not valid\"}]}")
        }
    }
    else {
        res.status(400).send("{\"errors\":[{\"code\": 3, \"message\": \"The request format is not valid\"}]}")
    }
})

app.get("/v1/games", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var result = []
    var valid = true
    const games = filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]"
    const gamesjson = JSON.parse(games)

    if (typeof (req.query.universeIds) == "string") {
        const splitorstring = (req.query.universeIds.includes(",") ? req.query.universeIds.split(',') : req.query.universeIds)
        if (typeof (splitorstring) == "string") {
            if (parseInt(splitorstring) > 0) {
                if (isNumeric(splitorstring) == false) {
                    valid = false
                }

                if (gamesjson.length > 0 && valid == true) {
                    gamesjson.forEach((game) => {
                        if (game["id"] == splitorstring) {
                            result.push({ id: splitorstring, rootPlaceId: game["rootPlaceId"], name: game["name"], description: game["description"], sourceName: null, sourceDescription: null, creator: { id: game["creatorTargetId"], name: game["creatorName"], Type: "User", isRNVAccount: false, hasVerifiedBadge: false }, price: null, allowedGearGenres: [], allowedGearCategories: [], isGenreEnforced: false, copyingAllowed: false, playing: 0, visits: 0, maxPlayers: 25, created: game["created"], updated: game["updated"], studioAccessToApisAllowed: game["studioAccessToApisAllowed"], createVipServerAllowed: true, universeAvatarType: "PlayerChoice", genre: "", isAllGenre: true, isFavoritedByUser: false, canonicalUrlPath: "/games/" + game["rootPlaceId"] + "/" + game["name"].replace(new RegExp(" ", "g"), "-") })
                            return
                        }
                    })
                }
            }
            else {
                valid = false
            }
        }
        else {
            splitorstring.forEach((id) => {
                if (isNumeric(id) == false) {
                    valid = false
                    return
                }

                if (gamesjson.length > 0 && valid == true) {
                    gamesjson.forEach((game) => {
                        if (game["id"] == id) {
                            result.push({ id: splitorstring, rootPlaceId: game["rootPlaceId"], name: game["name"], description: game["description"], sourceName: null, sourceDescription: null, creator: { id: game["creatorTargetId"], name: game["creatorName"], Type: "User", isRNVAccount: false, hasVerifiedBadge: false }, price: null, allowedGearGenres: [], allowedGearCategories: [], isGenreEnforced: false, copyingAllowed: false, playing: 0, visits: 0, maxPlayers: 25, created: game["created"], updated: game["updated"], studioAccessToApisAllowed: game["studioAccessToApisAllowed"], createVipServerAllowed: true, universeAvatarType: "PlayerChoice", genre: "", isAllGenre: true, isFavoritedByUser: false, canonicalUrlPath: "/games/" + game["rootPlaceId"] + "/" + game["name"].replace(new RegExp(" ", "g"), "-") })
                            return
                        }
                    })
                }
            })
        }


        if (valid == false) {
            res.status(400).send("{\"errors\": [{\"code\": 8, \"message\": \"The universe IDs specified are invalid.\"}]}")
            return
        }

        if (result.length > 0) {
            res.status(200).json({ data: result })
        }
        else {
            res.status(200).send("{\"data\": []}")
        }
    }
    else {
        if (req.query.universeIds != undefined) {
            req.query.universeIds.forEach((id) => {
                if (isNumeric(id) == false) {
                    valid = false
                    return
                }

                if (gamesjson.length > 0 && valid == true) {
                    gamesjson.forEach((game) => {
                        if (game["id"] == id) {
                            result.push({ id: splitorstring, rootPlaceId: game["rootPlaceId"], name: game["name"], description: game["description"], sourceName: null, sourceDescription: null, creator: { id: game["creatorTargetId"], name: game["creatorName"], Type: "User", isRNVAccount: false, hasVerifiedBadge: false }, price: null, allowedGearGenres: [], allowedGearCategories: [], isGenreEnforced: false, copyingAllowed: false, playing: 0, visits: 0, maxPlayers: 25, created: game["created"], updated: game["updated"], studioAccessToApisAllowed: game["studioAccessToApisAllowed"], createVipServerAllowed: true, universeAvatarType: "PlayerChoice", genre: "", isAllGenre: true, isFavoritedByUser: false, canonicalUrlPath: "/games/" + game["rootPlaceId"] + "/" + game["name"].replace(new RegExp(" ", "g"), "-") })
                            return
                        }
                    })
                }
            })
            if (valid == false) {
                res.status(400).send("{\"errors\": [{\"code\": 8, \"message\": \"The universe IDs specified are invalid.\"}]}")
                return
            }

            if (result.length > 0) {
                res.status(200).json({ data: result })
            }
            else {
                res.status(200).send("{\"data\": []}")
            }
        }
        else {
            res.status(400).send("{\"errors\": [{\"code\": 8, \"message\": \"The universe IDs specified are invalid.\"}]}")
        }
    }

})

app.get("/Game/AreFriends", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "text/plain")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/Game/AreFriends?userId=" + req.query.userId + "&otherUserIds=" + req.query.otherUserIds,
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var friendsarray = req.query.otherUserIds.includes(",") ? req.query.otherUserIds.split(",") : req.query.otherUserIds
        var friendsExistsList = []
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else {
                        if (line.startsWith("<Friendship")) {
                            //I know this is not optimized, but whatever, too lazy to rewrite the entire thing.
                            if (typeof (friendsarray) == "string" || typeof (friendsarray) == "number") {
                                if (line == "<Friendship Receiver=" + req.query.userId + " Sender=" + friendsarray + ">" || line == "<Friendship Receiver=" + friendsarray + " Sender=" + req.query.userId + ">") {
                                    if (friendsExistsList.includes(friendsarray) == false) {
                                        friendsExistsList.push(friendsarray)
                                    }
                                }
                            }
                            else {
                                for (var i = 0; i < friendsarray.length; i++) {
                                    if (line == "<Friendship Receiver=" + req.query.userId + " Sender=" + friendsarray[i] + ">" || line == "<Friendship Receiver=" + friendsarray[i] + " Sender=" + req.query.userId + ">\r\n") {
                                        if (friendsExistsList.includes(friendsarray[i]) == false) {
                                            friendsExistsList.push(friendsarray[i])
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    res.status(200).send((friendsExistsList.length > 0) ? "," + friendsExistsList.toString() + "," : "")
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("")
            }
        }
        else {
            res.status(200).send("")
        }
    }
})

app.get("/Friend/AreFriends", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/Friend/AreFriends?userId=" + req.query.userId + "&otherUserIds=" + req.query.otherUserIds,
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var friendsarray = (req.query.otherUserIds.includes(",")) ? req.query.otherUserIds.split(",") : req.query.otherUserIds
        var friendsExistsList = []
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else {
                        //I know this is not optimized, but whatever, too lazy to rewrite the entire thing.
                        if (line.startsWith("<Friendship")) {
                            if (typeof (friendsarray) == "string" || typeof (friendsarray) == "number") {
                                if (line == "<Friendship Receiver=" + req.query.userId + " Sender=" + friendsarray + ">" || line == "<Friendship Receiver=" + friendsarray + " Sender=" + req.query.userId + ">") {
                                    if (friendsExistsList.includes(friendsarray) == false) {
                                        friendsExistsList.push(friendsarray)
                                    }
                                }
                            }
                            else {
                                for (var i = 0; i < friendsarray.length; i++) {
                                    if (line == "<Friendship Receiver=" + req.query.userId + " Sender=" + friendsarray[i] + ">" || line == "<Friendship Receiver=" + friendsarray[i] + " Sender=" + req.query.userId + ">") {
                                        if (friendsExistsList.includes(friendsarray[i]) == false) {
                                            friendsExistsList.push(friendsarray[i])
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    res.status(200).send((friendsExistsList.length > 0) ? "," + friendsExistsList.toString() + "," : "")
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("")
            }
        }
        else {
            res.status(200).send("")
        }
    }
})

app.post("/user/accept-friend-request", async (req, res) => {
    var originUserId = 0
    if (req.headers["cookie"] != undefined) {
        //incase there's other cookies as well
        if (req.headers["cookie"].includes(';')) {
            var regex1 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)(;)")
            var match1 = regex1.exec(req.headers["cookie"])

            if (match1 != null && match1.length > 0) {
                var ROBLOSECURITYextracted = match1[0].slice(15, match1[0].length - 1)
                var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)

                if (typeof (extractedUserId) == "number") {
                    originUserId = parseInt(extractedUserId)
                }
                else {
                    res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
                    return
                }
            }
        }
        else {

            var regex2 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)")
            var match = regex2.exec(req.headers["cookie"])

            if (match != null && match.length > 0) {
                var ROBLOSECURITYextracted = match[0].slice(15, match[0].length)
                var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)
                if (typeof (extractedUserId) == "number") {
                    originUserId = parseInt(extractedUserId)
                }
                else {
                    res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
                    return
                }
            }
        }
    }
    else {
        res.status(401).json({ errors: [{ code: 9002, subcode: 0, message: "Authentication token is missing" }] })
        return
    }
    console.log("\x1b[32m%s\x1b[0m", "<INFO> Creating a friendship for " + originUserId + " and " + req.body.requesterUserId + "...")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/user/accept-friend-request",
                method: "POST",
                headers: {
                    "Cookie": req.headers["cookie"]
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(JSON.stringify(req.body))
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        var firstUserIdInfo = false
        var secondUserIdInfo = false
        res.setHeader("content-type", "application/json; charset=utf-8")
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line == "<Friendship Receiver=" + originUserId + " Sender=" + req.body["requesterUserId"] + ">" || line == "<Friendship Receiver=" + req.body["requesterUserId"] + " Sender=" + originUserId + ">") {
                        replacementtext = line
                    }
                    else if (line.startsWith("<PlayerInformation UserId=" + originUserId + " ")) {
                        firstUserIdInfo = true
                    }
                    else if (line.startsWith("<PlayerInformation UserId=" + req.body["requesterUserId"] + " ")) {
                        secondUserIdInfo = true
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        //do nothing
                    }
                    else {
                        filesystem.appendFileSync(RBDFpath, "<Friendship Receiver=" + originUserId + " Sender=" + req.body["requesterUserId"] + ">\r\n")
                        if (originUserId != userId && firstUserIdInfo == false) {
                            getUsernameFromMemory(originUserId).then(usernameResult => {
                                filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + originUserId + " Username=" + usernameResult + ">\r\n")
                            })
                        }
                        if (req.body["requesterUserId"] != userId && secondUserIdInfo == false) {
                            getUsernameFromMemory(req.body["requesterUserId"]).then(usernameResult => {
                                filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + req.body["requesterUserId"] + " Username=" + usernameResult + ">\r\n")
                            })
                        }

                    }

                }
                else {
                    res.status(500).end()
                    return
                }
            }
            else {
                filesystem.writeFileSync(RBDFpath, "RBDF==\r\n--This is a ReLive Datastore File! This is important if you want to save your datastore/badges/followers!\r\n\r\n")
                filesystem.appendFileSync(RBDFpath, "<Friendship Receiver=" + originUserId + " Sender=" + req.body["requesterUserId"] + ">\r\n")
                if (originUserId != userId) {
                    getUsernameFromMemory(originUserId).then(usernameResult => {
                        filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + originUserId + " Username=" + usernameResult + ">\r\n")
                    })
                }
                if (req.body["requesterUserId"] != userId) {
                    getUsernameFromMemory(req.body["requesterUserId"]).then(usernameResult => {
                        filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + req.body["requesterUserId"] + " Username=" + usernameResult + ">\r\n")
                    })
                }
            }
            res.status(200).json({ success: true, message: "Success" })
        }
        else {
            res.status(200).json({ success: true, message: "Success" })
        }
    }
})

app.post("/Game/CreateFriend", async (req, res) => {
    console.log("\x1b[32m%s\x1b[0m", "<INFO> Creating a friendship for " + req.query.firstUserId + " and " + req.query.secondUserId + "...")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/Game/CreateFriend?firstUserId=" + req.query.firstUserId + "&secondUserId=" + req.query.secondUserId,
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(JSON.stringify(req.body))
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        var firstUserIdInfo = false
        var secondUserIdInfo = false
        res.setHeader("content-type", "application/json; charset=utf-8")
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line == "<Friendship Receiver=" + req.query.firstUserId + " Sender=" + req.query.secondUserId + ">" || line == "<Friendship Receiver=" + req.query.secondUserId + " Sender=" + req.query.firstUserId + ">") {
                        replacementtext = line
                    }
                    else if (line.startsWith("<PlayerInformation UserId=" + req.query.firstUserId + " ")) {
                        firstUserIdInfo = true
                    }
                    else if (line.startsWith("<PlayerInformation UserId=" + req.query.secondUserId + " ")) {
                        secondUserIdInfo = true
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        //do nothing
                    }
                    else {
                        filesystem.appendFileSync(RBDFpath, "<Friendship Receiver=" + req.query.firstUserId + " Sender=" + req.query.secondUserId + ">\r\n")
                        if (req.query.firstUserId != userId && firstUserIdInfo == false) {
                            getUsernameFromMemory(req.query.firstUserId).then(usernameResult => {
                                filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + req.query.firstUserId + " Username=" + usernameResult + ">\r\n")
                            })
                        }
                        if (req.query.secondUserId != userId && secondUserIdInfo == false) {
                            getUsernameFromMemory(req.query.secondUserId).then(usernameResult => {
                                filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + req.query.secondUserId + " Username=" + usernameResult + ">\r\n")
                            })
                        }
                    }

                }
                else {
                    res.status(500).end()
                    return
                }
            }
            else {
                filesystem.writeFileSync(RBDFpath, "RBDF==\r\n--This is a ReLive Datastore File! This is important if you want to save your datastore/badges/followers!\r\n\r\n")
                filesystem.appendFileSync(RBDFpath, "<Friendship Receiver=" + req.query.firstUserId + " Sender=" + req.query.secondUserId + ">\r\n")
                if (req.query.firstUserId != userId) {
                    getUsernameFromMemory(req.query.firstUserId).then(usernameResult => {
                        filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + req.query.firstUserId + " Username=" + usernameResult + ">\r\n")
                    })
                }
                if (req.query.secondUserId != userId) {
                    getUsernameFromMemory(req.query.secondUserId).then(usernameResult => {
                        filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + req.query.secondUserId + " Username=" + usernameResult + ">\r\n")
                    })
                }
            }
            res.status(200).end()
        }
        else {
            res.status(200).end()
        }
    }
})

app.post("/Game/BreakFriend", async (req, res) => {
    console.log("\x1b[32m%s\x1b[0m", "<INFO> Breaking a friendship between " + req.query.firstUserId + " and " + req.query.secondUserId + "...")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/Game/BreakFriend?firstUserId=" + req.query.firstUserId + "&secondUserId=" + req.query.secondUserId,
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(JSON.stringify(req.body))
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        res.setHeader("content-type", "application/json; charset=utf-8")
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })
                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line == "<Friendship Receiver=" + req.query.firstUserId + " Sender=" + req.query.secondUserId + ">" || line == "<Friendship Receiver=" + req.query.secondUserId + " Sender=" + req.query.firstUserId + ">") {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        filesystem.writeFileSync(RBDFpath, filesystem.readFileSync(RBDFpath, "utf-8").replace(new RegExp(escapeRegExp(replacementtext + "\r\n"), "g"), ""))
                    }
                    else {
                        res.status(200).end()
                    }

                }
                else {
                    res.status(500).end()
                }
            }
            res.status(200).end()
        }
        else {
            res.status(200).end()
        }
    }
})

app.post("/Friend/BreakFriend", async (req, res) => {
    console.log("\x1b[32m%s\x1b[0m", "<INFO> Breaking a friendship between " + req.query.firstUserId + " and " + req.query.secondUserId + "...")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/Friend/BreakFriend?firstUserId=" + req.query.firstUserId + "&secondUserId=" + req.query.secondUserId,
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(JSON.stringify(req.body))
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        res.setHeader("content-type", "application/json; charset=utf-8")
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })
                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line == "<Friendship Receiver=" + req.query.firstUserId + " Sender=" + req.query.secondUserId + ">" || line == "<Friendship Receiver=" + req.query.secondUserId + " Sender=" + req.query.firstUserId + ">") {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        filesystem.writeFileSync(RBDFpath, filesystem.readFileSync(RBDFpath, "utf-8").replace(new RegExp(escapeRegExp(replacementtext + "\r\n"), "g"), ""))
                    }
                    else {
                        res.status(200).end()
                    }

                }
                else {
                    res.status(500).end()
                }
            }
            res.status(200).end()
        }
        else {
            res.status(200).end()
        }
    }
})

app.post("/Friend/CreateFriend", async (req, res) => {
    console.log("\x1b[32m%s\x1b[0m", "<INFO> Creating a friendship for " + req.query.firstUserid + " and " + req.query.secondUserId + "...")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/Friend/CreateFriend?firstUserId=" + req.query.firstUserId + "&secondUserId=" + req.query.secondUserId,
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(JSON.stringify(req.body))
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        var firstUserIdInfo = false
        var secondUserIdInfo = false
        res.setHeader("content-type", "application/json; charset=utf-8")
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line == "<Friendship Receiver=" + req.query.firstUserId + " Sender=" + req.query.secondUserId + ">" || line == "<Friendship Receiver=" + req.query.secondUserId + " Sender=" + req.query.firstUserId + ">") {
                        replacementtext = line
                    }
                    else if (line.startsWith("<PlayerInformation UserId=" + req.query.firstUserId + " ")) {
                        firstUserIdInfo = true
                    }
                    else if (line.startsWith("<PlayerInformation UserId=" + req.query.secondUserId + " ")) {
                        secondUserIdInfo = true
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        //do nothing
                    }
                    else {
                        filesystem.appendFileSync(RBDFpath, "<Friendship Receiver=" + req.query.firstUserId + " Sender=" + req.query.secondUserId + ">\r\n")
                        if (req.query.firstUserId != userId && firstUserIdInfo == false) {
                            getUsernameFromMemory(req.query.firstUserId).then(usernameResult => {
                                filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + req.query.firstUserId + " Username=" + usernameResult + ">\r\n")
                            })
                        }
                        if (req.query.secondUserId != userId && secondUserIdInfo == false) {
                            getUsernameFromMemory(req.query.secondUserId).then(usernameResult => {
                                filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + req.query.secondUserId + " Username=" + usernameResult + ">\r\n")
                            })
                        }
                    }

                }
                else {
                    res.status(500).end()
                    return
                }
            }
            else {
                filesystem.writeFileSync(RBDFpath, "RBDF==\r\n--This is a ReLive Datastore File! This is important if you want to save your datastore/badges/followers!\r\n\r\n")
                filesystem.appendFileSync(RBDFpath, "<Friendship Receiver=" + req.query.firstUserId + " Sender=" + req.query.secondUserId + ">\r\n")
                if (req.query.firstUserId != userId) {
                    getUsernameFromMemory(req.query.firstUserId).then(usernameResult => {
                        filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + req.query.firstUserId + " Username=" + usernameResult + ">\r\n")
                    })
                }
                if (req.query.secondUserId != userId) {
                    getUsernameFromMemory(req.query.secondUserId).then(usernameResult => {
                        filesystem.appendFileSync(RBDFpath, "<PlayerInformation UserId=" + req.query.secondUserId + " Username=" + usernameResult + ">\r\n")
                    })
                }
            }
            res.status(200).end()
        }
        else {
            res.status(200).end()
        }
    }
})

function changeROBLOSECURITYOnLauncher(roblosecurityedit) {
    if (allowTCPLauncher) {
        var client
        if (disableTCPAuth == true) {
            client = new Socket()
        }
        else {
            client = new LauncherSocket()
        }

        var options = {
            host: "127.0.0.1",
            port: 50355
        }
        if (verbose == true && debuglevel == 2) {
            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connecting to 127.0.0.1:50355 to update the ROBLOSECURITY")
        }
        client.connect(options, () => {
            if (verbose) { console.log("\x1b[34m%s\x1b[0m", "<INFO> Connected to the launcher via TCP!") }

            client.on("data", message => {
                if (message.toString("utf8") == "200") {
                    if (verbose == true && debuglevel == 2) {
                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Received 200 from server, assuming it's successful")
                    }
                    if (verbose) { console.log("\x1b[34m%s\x1b[0m", "<INFO> Successfully updated ROBLOSECURITY on the launcher! Disconnecting...") }
                    client.end()
                }
                else {
                    if (verbose == true && debuglevel == 2) {
                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Server response: " + message.toString("utf8"))
                    }
                    if (verbose) { console.log("\x1b[33m%s\x1b[0m", "<WARN> Something went wrong while trying to update the ROBLOSECURITY, the new ROBLOSECURITY will only be used this session! Disconnecting...") }
                    client.end()
                }
            })
        })

        client.write(Buffer.concat([Buffer.from((276312498).toString(16), "hex"), Buffer.from("URS", "utf8"), zlib.gzipSync(Buffer.from(roblosecurityedit, "utf8"))]))
    }
    else {
        console.log("\x1b[31m%s\x1b[0m", "<ERROR> You can't contact the launcher as TCP communication is disabled by command line. Please remove --disableTCP from your command line and restart the server!")
    }
}


app.post("/v1/persistence/:type/multi-get", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/v1/persistence/" + req.params.type + "/multi-get",
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(JSON.stringify(req.body))
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        var result = ""
        if (enableDataStore == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                req.body.keys.forEach(async (dataBody) => {
                    const stream = filesystem.createReadStream(RBDFpath)

                    const rl = readline.createInterface({
                        input: stream,
                        crlfDelay: Infinity
                    })

                    for await (const line of rl) {
                        if (line == "RBDF==") {
                            verified = true
                        }
                        else if (line.includes("DataStoreName=\"" + dataBody.key + "\"") && line.includes("Key=\"" + dataBody.target + "\"") && line.includes("Scope=" + dataBody.scope)) {
                            replacementtext = line
                            break
                        }
                    }
                    stream.destroy()
                    rl.close()
                    if (verified == true) {
                        if (replacementtext != "") {
                            var myRegExp = new RegExp('Value\=\"(.*)\"')
                            var match = myRegExp.exec(replacementtext)
                            if (match.length > 0) {
                                if (dataBody == req.body.keys[req.body.keys.length - 1]) {
                                    result = "{\"entries\": [" + result + " {\"key\": \"" + dataBody.key + "\", \"scope\": \"" + dataBody.scope + "\", \"target\": \"" + dataBody.target + "\", \"usn\": \"0.0.0.01\", \"value\": \"" + (match[1] != undefined ? match[1] : "").replace(new RegExp("\\\"", "g"), "\\\"") + "\"}]}"
                                    res.status(200).send(result)
                                } else {
                                    result += "{\"key\": \"" + dataBody.key + "\", \"scope\": \"" + dataBody.scope + "\", \"target\": \"" + dataBody.target + "\", \"usn\": \"0.0.0.01\", \"value\": \"" + (match[1] != undefined ? match[1] : "") + "\"},"

                                }
                            }
                        }
                        else {
                            if (dataBody == req.body.keys[req.body.keys.length - 1]) {
                                result = "{\"entries\": []}"
                                res.status(200).send(result)
                            }
                        }
                    }
                    else {
                        res.status(500).end()
                        return
                    }
                })

            }
            else {
                res.status(200).send("{\"entries\": []}")
            }
        }
        else {
            res.status(200).send("{\"entries\": []}")
        }
    }

})

app.get("/v1/persistence/:type/list", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: req.originalUrl,
                method: "GET"
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = []
        if (enableDataStore == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.includes("DataStoreName=\"" + req.query.key + "\"") && line.includes("Scope=" + req.query.scope) && line.includes("Type=" + req.params.type)) {
                        replacementtext.push(line)
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext.length > 0) {
                        var resulttext = ""
                        replacementtext.forEach((datastoretext) => {
                            var myRegExp = new RegExp('Value\=\"(.*?)\"')
                            var myRegExp2 = new RegExp('Key\=\"(.*?)\"')
                            var match = myRegExp.exec(datastoretext)
                            var match2 = myRegExp2.exec(datastoretext)
                            if (match != null && match.length > 0 && match2 != null && match2.length > 0) {
                                var value = match[1] != undefined ? match[1] : ""
                                var target = match2[1] != undefined ? match2[1] : ""
                                if (req.query.minValue != undefined && req.query.maxValue != undefined) {
                                    if (isNumeric(value)) {
                                        if (isNumeric(req.query.minValue) && isNumeric(req.query.maxValue)) {
                                            var valueConverted = parseFloat(value)
                                            var minValue = parseFloat(req.query.minValue)
                                            var maxValue = parseFloat(req.query.maxValue)

                                            if (valueConverted >= minValue && valueConverted <= maxValue) {
                                                if (datastoretext == replacementtext[replacementtext.length - 1]) {
                                                    resulttext += "{\"value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"usn\": \"0.0.0.01\"}"
                                                }
                                                else {
                                                    resulttext += "{\"value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"usn\": \"0.0.0.01\"}, "
                                                }
                                            }
                                        }
                                    }
                                }
                                else if (req.query.minValue != undefined) {
                                    if (isNumeric(value)) {
                                        if (isNumeric(req.query.minValue)) {
                                            var valueConverted = parseFloat(value)
                                            var minValue = parseFloat(req.query.minValue)

                                            if (valueConverted >= minValue) {
                                                if (datastoretext == replacementtext[replacementtext.length - 1]) {
                                                    resulttext += "{\"value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"usn\": \"0.0.0.01\"}"
                                                }
                                                else {
                                                    resulttext += "{\"value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"usn\": \"0.0.0.01\"}, "
                                                }
                                            }
                                        }
                                    }
                                }
                                else if (req.query.maxValue != undefined) {
                                    if (isNumeric(value)) {
                                        if (isNumeric(req.query.maxValue)) {
                                            var valueConverted = parseFloat(value)
                                            var maxValue = parseFloat(req.query.maxValue)

                                            if (valueConverted <= maxValue) {
                                                if (datastoretext == replacementtext[replacementtext.length - 1]) {
                                                    resulttext += "{\"value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"usn\": \"0.0.0.01\"}"
                                                }
                                                else {
                                                    resulttext += "{\"value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"usn\": \"0.0.0.01\"}, "
                                                }
                                            }
                                        }
                                    }
                                }
                                else {
                                    if (datastoretext == replacementtext[replacementtext.length - 1]) {
                                        resulttext += "{\"value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"usn\": \"0.0.0.01\"}"
                                    }
                                    else {
                                        resulttext += "{\"value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"usn\": \"0.0.0.01\"}, "
                                    }
                                }

                            }
                        })
                        if (resulttext != "") {
                            var beforeEditJson = JSON.parse("[" + resulttext + "]")
                            if (req.query.direction == "asc") {
                                beforeEditJson.sort((a, b) => a.value - b.value)
                            }
                            else {
                                beforeEditJson.sort((a, b) => b.value - a.value)
                            }
                            var afterEdit = JSON.stringify(beforeEditJson)
                            afterEdit = afterEdit.slice(1, afterEdit.length - 1)
                            res.status(200).send("{\"entries\":[" + afterEdit + "],\"lastEvaluatedKey\":null}")
                        }
                        else {
                            res.status(200).send("{\"entries\":[],\"lastEvaluatedKey\":null}")
                        }
                    }
                    else {
                        res.status(200).send("{\"entries\":[],\"lastEvaluatedKey\":null}")
                    }
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("{\"entries\":[],\"lastEvaluatedKey\":null}")
            }
        }
        else {
            res.status(200).send("{\"entries\":[],\"lastEvaluatedKey\":null}")
        }
    }
})

app.get("/v1/persistence/:type", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/v1/persistence/" + req.params.type + "?scope=" + req.query.scope + "&key=" + req.query.key + "&target=" + req.query.target,
                method: "GET"
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        if (enableDataStore == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.includes("DataStoreName=\"" + req.query.key + "\"") && line.includes("Key=\"" + req.query.target + "\"") && line.includes("Scope=" + req.query.scope)) {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        var myRegExp = new RegExp('Value\=\"(.*)\"')
                        var match = myRegExp.exec(replacementtext)
                        if (match.length > 0) {
                            res.status(200).send(match[1] != undefined ? match[1] : "")
                        }
                        else {
                            res.status(200).end()
                        }
                    }
                    else {
                        res.status(200).end()

                    }
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).end()
            }
        }
        else {
            res.status(200).end()
        }
    }
})

app.post("/v1/persistence/:type/remove", async (req, res) => {
    console.log("\x1b[32m%s\x1b[0m", "<INFO> Removing a value from the datastore...")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/v1/persistence/" + req.params.type + "/remove?scope=" + req.query.scope + "&target=" + req.query.target + "&key=" + req.query.key,
                method: "POST",
                headers: {
                    "Content-Type": "application/octet-stream"
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(req.body)
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        res.setHeader("content-type", "application/json; charset=utf-8")
        if (enableDataStore == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.includes("DataStoreName=\"" + req.query.key + "\"") && line.includes("Key=\"" + req.query.target + "\"") && line.includes("Scope=" + req.query.scope)) {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        var myRegExp = new RegExp('Value\=\"(.*)\"')
                        var match = myRegExp.exec(replacementtext)
                        if (match.length > 0) {
                            filesystem.writeFileSync(RBDFpath, filesystem.readFileSync(RBDFpath, "utf-8").replace(replacementtext, ""))
                            res.status(200).send(match[1] != undefined ? match[1] : "")
                            return
                        }
                    }
                }
                else {
                    res.status(500).end()
                    return
                }
            }
            res.status(200).end()
        }
        else {
            res.status(200).end()
        }
    }
})

app.post("/v1/persistence/:type", async (req, res) => {
    console.log("\x1b[32m%s\x1b[0m", "<INFO> Adding a value to the datastore...")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/v1/persistence/" + req.params.type + "?scope=" + req.query.scope + "&target=" + req.query.target + "&key=" + req.query.key,
                method: "POST",
                headers: {
                    "Content-Type": "application/octet-stream"
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(req.body)
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        res.setHeader("content-type", "application/json; charset=utf-8")
        if (enableDataStore == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.includes("DataStoreName=\"" + req.query.key + "\"") && line.includes("Key=\"" + req.query.target + "\"") && line.includes("Scope=" + req.query.scope)) {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        filesystem.writeFileSync(RBDFpath, filesystem.readFileSync(RBDFpath, "utf-8").replace(replacementtext, "<DataStore Key=\"" + req.query.target + "\" Scope=" + req.query.scope + " Type=" + req.params.type + " DataStoreName=\"" + req.query.key + "\" Value=\"" + req.body.replace(new RegExp("\0", "g"), "") + "\">"))
                    }
                    else {
                        filesystem.appendFileSync(RBDFpath, "<DataStore Key=\"" + req.query.target + "\" Scope=" + req.query.scope + " Type=" + req.params.type + " DataStoreName=\"" + req.query.key + "\" Value=\"" + req.body.replace(new RegExp("\0", "g"), "") + "\">\r\n")
                    }

                }
                else {
                    res.status(500).end()
                }
            }
            else {
                filesystem.writeFileSync(RBDFpath, "RBDF==\r\n--This is a ReLive Datastore File! This is important if you want to save your datastore/badges/followers!\r\n\r\n")
                filesystem.appendFileSync(RBDFpath, "<DataStore Key=\"" + req.query.target + "\" Scope=" + req.query.scope + " Type=" + req.params.type + " DataStoreName=\"" + req.query.key + "\" Value=\"" + req.body.replace(new RegExp("\0", "g"), "") + "\">\r\n")
            }
            res.status(200).send("{\"usn\":\"0.0.0.01\"}") //STUB
        }
        else {
            res.status(200).send("{\"usn\":\"0.0.0.01\"}") //STUB
        }
    }
})

app.post("/user/decline-friend-request", (req, res) => {
    res.status(200).send("{\"success\": true, \"message\": \"Success\"}")
})

app.post("/persistence/set", async (req, res) => {
    console.log("\x1b[32m%s\x1b[0m", "<INFO> Adding a value to the datastore...")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/persistence/set?scope=" + req.query.scope + "&target=" + req.query.target + "&type=" + req.query.type + "&key=" + req.query.key,
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-decoded"
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.setHeader("content-type", "application/json; charset=utf-8")
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(req.body)
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        res.setHeader("content-type", "application/json; charset=utf-8")
        if (enableDataStore == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.includes("DataStoreName=\"" + req.query.key + "\"") && line.includes("Key=\"" + req.query.target + "\"") && line.includes("Scope=" + req.query.scope)) {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        filesystem.writeFileSync(RBDFpath, filesystem.readFileSync(RBDFpath, "utf-8").replace(replacementtext, "<DataStore Key=\"" + req.query.target + "\" Scope=" + req.query.scope + " Type=" + req.query.type + " DataStoreName=\"" + req.query.key + "\" Value=\"" + req.body.value.replace(new RegExp("\0", "g"), "") + "\">"))
                    }
                    else {
                        filesystem.appendFileSync(RBDFpath, "<DataStore Key=\"" + req.query.target + "\" Scope=" + req.query.scope + " Type=" + req.query.type + " DataStoreName=\"" + req.query.key + "\" Value=\"" + req.body.value.replace(new RegExp("\0", "g"), "") + "\">\r\n")
                    }

                }
                else {
                    res.status(500).end()
                }
            }
            else {
                filesystem.writeFileSync(RBDFpath, "RBDF==\r\n--This is a ReLive Datastore File! This is important if you want to save your datastore/badges/followers!\r\n\r\n")
                filesystem.appendFileSync(RBDFpath, "<DataStore Key=\"" + req.query.target + "\" Scope=" + req.query.scope + " Type=" + req.query.type + " DataStoreName=\"" + req.query.key + "\" Value=\"" + req.body.value.replace(new RegExp("\0", "g"), "") + "\">\r\n")
            }
            res.status(200).send("{\"data\":{\"value\":\"" + req.body.value.slice(1).slice(0, -1).replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\"}}")
        }
        else {
            res.status(200).send("{\"data\":[]}")
        }
    }
})

app.post("/persistence/setblob.ashx", trueRaw(100 * MB), async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    var data = undefined
    var verified = false
    var replacementtext = ""
    if (isNumeric(req.query.placeid)) {
        try {
            if (req.headers["content-encoding"] == "gzip") {
                data = zlib.unzipSync(await req.body, { maxOutputLength: 100 * MB })
            }
            else if (req.headers["content-encoding"] == "deflate") {
                data = zlib.inflateSync(await req.body, { maxOutputLength: 100 * MB })
            }
            else {
                data = await req.body
            }
        }
        catch {
            res.status(413).end()
        }

        if (enableDataPersistence == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            console.log("\x1b[32m%s\x1b[0m", "<INFO> Adding value to datastore (Data Persistence)")
            var hash = ""
            var ready = false
            if (filesystem.existsSync(assetfolder + "/" + req.query.placeid + ".rbxl")) {
                getMD5FileHash(assetfolder + "/" + req.query.placeid + ".rbxl").then((result) => {
                    hash = result
                    ready = true
                })
            }
            else if (filesystem.existsSync(assetfolder + "/" + req.query.placeid + ".rbxlx")) {
                getMD5FileHash(assetfolder + "/" + req.query.placeid + ".rbxlx").then((result) => {
                    hash = result
                    ready = true
                })
            }
            else if (filesystem.existsSync("./uploads/" + req.query.placeid)) {
                getMD5FileHash("./uploads/" + req.query.placeid).then((result) => {
                    hash = result
                    ready = true
                })
            }

            ready = true
            while (ready == false) {
                //do nothing
                await delay(50)
            }
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.startsWith("<DataPersistence userId=" + req.query.userid + " placeId=" + req.query.placeid + hash + " table=\"")) {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        filesystem.writeFileSync(RBDFpath, filesystem.readFileSync(RBDFpath, "utf-8").replace(replacementtext, "<DataPersistence userId=" + req.query.userid + " placeId=" + req.query.placeid + hash + " table=\"" + zlib.gzipSync(Buffer.from(data, "utf8")).toString("base64") + "\">"))
                    }
                    else {
                        filesystem.appendFileSync(RBDFpath, "<DataPersistence userId=" + req.query.userid + " placeId=" + req.query.placeid + hash + " table=\"" + zlib.gzipSync(Buffer.from(data, "utf8")).toString("base64") + "\">\r\n")
                    }

                }
                else {
                    res.status(500).end()
                }
            }
            else {
                filesystem.writeFileSync(RBDFpath, "RBDF==\r\n--This is a ReLive Datastore File! This is important if you want to save your datastore/badges/followers!\r\n\r\n")
                filesystem.appendFileSync(RBDFpath, "<DataPersistence userId=" + req.query.userid + " placeId=" + req.query.placeid + hash + " table=\"" + zlib.gzipSync(Buffer.from(data, "utf8")).toString("base64") + "\">\r\n")
            }
            res.status(200).end()
        }
        else {
            res.status(200).end()
        }
    }
    else {
        res.status(400).end()
    }
})

app.get("/persistence/getbloburl.ashx", async (req, res) => {
    console.log("\x1b[32m%s\x1b[0m", "<INFO> Getting value from datastore (Data Persistence)")
    res.setHeader("cache-control", "no-cache")
    var verified = false
    var replacementtext = ""
    var hash = ""
    var ready = false
    if (isNumeric(req.query.placeid)) {
        if (filesystem.existsSync(assetfolder + "/" + req.query.placeid + ".rbxl")) {
            getMD5FileHash(assetfolder + "/" + req.query.placeid + ".rbxl").then((result) => {
                hash = result
                ready = true
            })
        }
        else if (filesystem.existsSync(assetfolder + "/" + req.query.placeid + ".rbxlx")) {
            getMD5FileHash(assetfolder + "/" + req.query.placeid + ".rbxlx").then((result) => {
                hash = result
                ready = true
            })
        }
        else if (filesystem.existsSync("./uploads/" + req.query.placeid)) {
            getMD5FileHash("./uploads/" + req.query.placeid).then((result) => {
                hash = result
                ready = true
            })
        }

        ready = true

        while (ready == false) {
            await delay(50)
        }
        if (enableDataPersistence == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.startsWith("<DataPersistence userId=" + req.query.userid + " placeId=" + req.query.placeid + hash + " table=\"")) {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        var myRegExp = new RegExp('table="(.*)">$')
                        var match = myRegExp.exec(replacementtext)
                        if (match.length > 0) {
                            var value = match[1] != undefined ? zlib.unzipSync(Buffer.from(match[1], "base64")).toString("utf8") : "<Table></Table>"
                            res.status(200).send(value)
                        }
                        else {
                            res.status(200).send("<Table></Table>")
                        }
                    }
                    else {
                        res.status(200).send("<Table></Table>")

                    }
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("<Table></Table>")
            }
        }
        else {
            res.status(200).send("<Table></Table>")
        }
    }
    else {
        res.status(400).end()
    }
})

app.post("/persistence/getsortedvalues", async (req, res) => {
    /*res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"data\":{\"Entries\":[],\"ExclusiveStartKey\":null}}") //STUB*/
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: req.originalUrl,
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-decoded"
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(req.body)
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = []
        if (enableDataStore == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.includes("DataStoreName=\"" + req.query.key + "\"") && line.includes("Scope=" + req.query.scope) && line.includes("Type=" + req.query.type)) {
                        replacementtext.push(line)
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext.length > 0) {
                        var resulttext = ""
                        replacementtext.forEach((datastoretext) => {
                            var myRegExp = new RegExp('Value\=\"(.*?)\"')
                            var myRegExp2 = new RegExp('Key\=\"(.*?)\"')
                            var match = myRegExp.exec(datastoretext)
                            var match2 = myRegExp2.exec(datastoretext)
                            if (match != null && match.length > 0 && match2 != null && match2.length > 0) {
                                var value = match[1] != undefined ? match[1] : ""
                                var target = match2[1] != undefined ? match2[1] : ""
                                if (req.query.inclusiveMinValue != undefined && req.query.inclusiveMaxValue != undefined) {
                                    if (isNumeric(value)) {
                                        if (isNumeric(req.query.inclusiveMinValue) && isNumeric(req.query.inclusiveMaxValue)) {
                                            var valueConverted = parseFloat(value)
                                            var minValue = parseFloat(req.query.inclusiveMinValue)
                                            var maxValue = parseFloat(req.query.inclusiveMaxValue)

                                            if (valueConverted >= minValue && valueConverted <= maxValue) {
                                                if (datastoretext == replacementtext[replacementtext.length - 1]) {
                                                    resulttext += "{\"Value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"Target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\"}"
                                                }
                                                else {
                                                    resulttext += "{\"Value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"Target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\"}, "
                                                }
                                            }
                                        }
                                    }
                                }
                                else if (req.query.inclusiveMinValue != undefined) {
                                    if (isNumeric(value)) {
                                        if (isNumeric(req.query.inclusiveMinValue)) {
                                            var valueConverted = parseFloat(value)
                                            var minValue = parseFloat(req.query.inclusiveMinValue)

                                            if (valueConverted >= minValue) {
                                                if (datastoretext == replacementtext[replacementtext.length - 1]) {
                                                    resulttext += "{\"Value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"Target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\"}"
                                                }
                                                else {
                                                    resulttext += "{\"Value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"Target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\"}, "
                                                }
                                            }
                                        }
                                    }
                                }
                                else if (req.query.inclusiveMaxValue != undefined) {
                                    if (isNumeric(value)) {
                                        if (isNumeric(req.query.inclusiveMaxValue)) {
                                            var valueConverted = parseFloat(value)
                                            var maxValue = parseFloat(req.query.inclusiveMaxValue)

                                            if (valueConverted <= maxValue) {
                                                if (datastoretext == replacementtext[replacementtext.length - 1]) {
                                                    resulttext += "{\"Value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"Target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\"}"
                                                }
                                                else {
                                                    resulttext += "{\"Value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"Target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\"}, "
                                                }
                                            }
                                        }
                                    }
                                }
                                else {
                                    if (datastoretext == replacementtext[replacementtext.length - 1]) {
                                        resulttext += "{\"Value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"Target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\"}"
                                    }
                                    else {
                                        resulttext += "{\"Value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\", \"Target\": \"" + target.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\"}, "
                                    }
                                }

                            }
                        })
                        if (resulttext != "") {
                            var beforeEditJson = JSON.parse("[" + resulttext + "]")
                            if (req.query.ascending == "True") {
                                beforeEditJson.sort((a, b) => a.Value - b.Value)
                            }
                            else {
                                beforeEditJson.sort((a, b) => b.Value - a.Value)
                            }
                            var afterEdit = JSON.stringify(beforeEditJson)
                            afterEdit = afterEdit.slice(1, afterEdit.length - 1)
                            res.status(200).send("{\"data\":{\"Entries\":[" + afterEdit + "],\"ExclusiveStartKey\":null}}")
                        }
                        else {
                            res.status(200).send("{\"data\":{\"Entries\":[],\"ExclusiveStartKey\":null}}")
                        }
                    }
                    else {
                        res.status(200).send("{\"data\":{\"Entries\":[],\"ExclusiveStartKey\":null}}")
                    }
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("{\"data\":{\"Entries\":[],\"ExclusiveStartKey\":null}}")
            }
        }
        else {
            res.status(200).send("{\"data\":{\"Entries\":[],\"ExclusiveStartKey\":null}}")
        }
    }
})

app.post("/persistence/getV2", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/persistence/getV2?scope=" + req.query.scope,
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-decoded"
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(req.body)
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var replacementtext = ""
        if (enableDataStore == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.includes("DataStoreName=\"" + req.body.qkeys[2] + "\"") && line.includes("Key=\"" + req.body.qkeys[1] + "\"") && line.includes("Scope=" + req.query.scope)) {
                        replacementtext = line
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (replacementtext != "") {
                        var myRegExp = new RegExp('Value\=\"(.*)\"')
                        var match = myRegExp.exec(replacementtext)
                        if (match.length > 0) {
                            var value = match[1] != undefined ? match[1] : ""
                            res.status(200).send("{\"data\":[{\"Key\": {\"Scope\":\"" + req.query.scope + "\", \"Target\": \"" + req.body.qkeys[1] + "\", \"Key\": \"" + req.body.qkeys[2] + "\"},\"Value\": \"" + value.replace(new RegExp("\\\\", "g"), "\\\\").replace(new RegExp("\"", "g"), "\\\"") + "\"}]}")
                        }
                        else {
                            res.status(200).send("{\"data\":[]}")
                        }
                    }
                    else {
                        res.status(200).send("{\"data\":[]}")

                    }
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("{\"data\":[]}")
            }
        }
        else {
            res.status(200).send("{\"data\":[]}")
        }
    }
})

app.post("/v1/user/following-exists", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/v1/user/following-exists",
                method: "POST",
                headers: req.headers
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })

            req1.write(JSON.stringify(req.body))
            req1.end()
        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var result = []

        if (req.headers["cookie"] != undefined && req.headers["cookie"].includes(".ROBLOSECURITY=") == false) {
            res.status(401).send("{\"errors\": [{\"code\": 9002, \"subcode\": 0, \"message\": \"Authentication token is missing\"}]}")
            return
        }

        if (req.headers["cookie"] != undefined) {
            if (jwt.verify(req.headers["cookie"].slice(req.headers["cookie"].lastIndexOf("|_") + 2), secretKey, { algorithms: "HS256" })) {
                var userjson = jwt.decode(req.headers["cookie"].slice(req.headers["cookie"].lastIndexOf("|_") + 2))

                if (userjson["userid"] != undefined && typeof (userjson["userid"]) == "number") {
                    userIdfromROBLOSECURITY = userjson["userid"]
                }
                else {
                    res.status(401).send("{\"errors\":[{\"code\": 0, \"message\": \"Authorization has been denied for this request.\"}]}")
                    return
                }
            } else {
                res.status(401).send("{\"errors\":[{\"code\": 0, \"message\": \"Authorization has been denied for this request.\"}]}")
                return
            }
        }
        else {
            res.status(401).send("{\"errors\":[{\"code\": 9002, \"subecode\": 0 \"message\": \"Authorization token is missing\"}]}")
            return
        }

        if (Array.isArray(req.body["targetUserIds"]) == false) {
            res.status(400).send("{\"errors\":[{\"code\": 1, \"message\": \"Request is not in the correct format\"}]}")
            return
        }

        if (enableFollow == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else {
                        req.body["targetUserIds"].forEach((id) => {
                            if (line.trim() == "<Following userId=" + userIdfromROBLOSECURITY + " followerUserId=" + id + ">") {
                                if (result.find((a) => a.userId == id) != undefined) {
                                    if (result.map(e => (e.userId, e.isFollowed)).indexOf((id, true)) > -1) {
                                        result[result.map(e => (e.userId, e.isFollowed)).indexOf((id, true))] = { isFollowing: true, isFollowed: true, userId: id }
                                    }
                                }
                                else {
                                    result.push({ isFollowing: true, isFollowed: false, userId: id })
                                }
                            }
                            else if (line.trim() == "<Following userId=" + id + " followerUserId=" + userIdfromROBLOSECURITY + ">") {
                                if (result.find((a) => a.userId == id) != undefined) {
                                    if (result.map(e => (e.userId, e.isFollowing)).indexOf((id, true)) > -1) {
                                        result[result.map(e => (e.userId, e.isFollowing)).indexOf((id, true))] = { isFollowing: true, isFollowed: true, userId: id }
                                    }
                                }
                                else {
                                    result.push({ isFollowing: false, isFollowed: true, userId: id })
                                }
                            }
                        })
                    }
                }
                stream.destroy()
                rl.close()
                req.body["targetUserIds"].forEach((id) => {
                    if (result.find((a) => a.userId == id) == undefined) {
                        result.push({ isFollowing: false, isFollowed: false, userId: id })
                    }
                })

                if (verified == true) {
                    res.status(200).send("{\"followings\": " + JSON.stringify(result) + "}")
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                req.body["targetUserIds"].forEach((id) => {
                    if (result.find((a) => a.userId == id) == undefined) {
                        result.push({ isFollowing: false, isFollowed: false, userId: id })
                    }
                })
                res.status(200).send("{\"followings\": " + JSON.stringify(result) + "}")
            }
        }
        else {
            req.body["targetUserIds"].forEach((id) => {
                if (result.find((a) => a.userId == id) == undefined) {
                    result.push({ isFollowing: false, isFollowed: false, userId: id })
                }
            })
            res.status(200).send("{\"followings\": " + JSON.stringify(result) + "}")
        }
    }
})

app.get("/user/following-exists", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/user/following-exists?userId=" + req.query.userId + "&followerUserId=" + req.query.followerUserId,
                method: "GET"
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var isFollowing = false
        if (enableFollow == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.trim() == "<Following userId=" + req.query.followerUserId + " followerUserId=" + req.query.userId + ">") {
                        isFollowing = true
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (isFollowing == true) {
                        res.status(200).send("{\"success\":true,\"isFollowing\":true}")
                    }
                    else {
                        res.status(200).send("{\"success\":true,\"isFollowing\":false}")
                    }
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("{\"success\":true,\"isFollowing\":false}")
            }
        }
        else {
            res.status(200).send("{\"success\":true,\"isFollowing\":false}")
        }
    }
})

app.post("/user/follow", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/user/follow",
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Cookie": req.headers["cookie"] != undefined ? req.headers["cookie"] : ""
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(JSON.stringify(req.body))
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var isFollowing = false
        var originUserId = 0
        if (req.headers["cookie"] != undefined) {
            //incase there's other cookies as well
            if (req.headers["cookie"].includes(';')) {
                var regex1 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)(;)")
                var match1 = regex1.exec(req.headers["cookie"])

                if (match1 != null && match1.length > 0) {
                    var ROBLOSECURITYextracted = match1[0].slice(15, match1[0].length - 1)
                    var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)

                    if (typeof (extractedUserId) == "number") {
                        originUserId = extractedUserId
                    }
                    else {
                        if (req.query.userId == undefined) {
                            res.status(401).json({ success: false, message: "Failure" })
                            return
                        }
                    }
                }
                else {
                    res.status(401).json({ success: false, message: "Failure" })
                    return
                }
            }
            else {

                var regex2 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)")
                var match = regex2.exec(req.headers["cookie"])

                if (match != null && match.length > 0) {
                    var ROBLOSECURITYextracted = match[0].slice(15, match[0].length)
                    var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)
                    if (typeof (extractedUserId) == "number") {
                        originUserId = extractedUserId
                    }
                    else {
                        if (req.query.userId == undefined) {
                            res.status(401).json({ success: false, message: "Failure" })
                            return
                        }
                    }
                }
                else {
                    res.status(401).json({ success: false, message: "Failure" })
                    return
                }
            }
        }
        else {
            if (req.query.userId == undefined) {
                res.status(401).json({ success: false, message: "Failure" })
                return
            }
        }

        if ((typeof (req.body.followedUserId) == "string" && isNumeric(req.body.followedUserId) == false )) {
            res.status(400).json({ success: false, message: "Invalid followerUserId" })
            return
        }
        if (enableFollow == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.trim() == "<Following userId=" + originUserId + " followerUserId=" + req.body.followedUserId + ">") {
                        isFollowing = true
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (isFollowing == false) {
                        if (originUserId != undefined) {
                            filesystem.appendFileSync(RBDFpath, "<Following userId=" + originUserId + " followerUserId=" + req.body.followedUserId + ">\r\n")
                        }
                        else {
                            filesystem.appendFileSync(RBDFpath, "<Following userId=" + userId + " followerUserId=" + req.body.followedUserId + ">\r\n")
                        }
                    }
                }
                else {
                    res.status(500).end()
                    return
                }
            }
            else {
                filesystem.writeFileSync(RBDFpath, "RBDF==\r\n--This is a ReLive Datastore File! This is important if you want to save your datastore/badges/followers!\r\n\r\n")
                if (originUserId != undefined) {
                    filesystem.appendFileSync(RBDFpath, "<Following userId=" + originUserId + " followerUserId=" + req.body.followedUserId + ">\r\n")
                }
                else {
                    filesystem.appendFileSync(RBDFpath, "<Following userId=" + userId + " followerUserId=" + req.body.followedUserId + ">\r\n")
                }
            }
            res.status(200).json({ success: true, message: "Success" })
        }
        else {
            res.status(200).json({ success: true, message: "Success" })
        }
    }
})

app.post("/user/unfollow", async (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/user/unfollow?userId=" + userId,
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                }
            }

            var req1 = http.request(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
            req1.write(JSON.stringify(req.body))
            req1.end()

        } catch {
            res.status(500).end()
        }
    }
    else {
        var verified = false
        var isFollowing = false
        if (enableFollow == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else if (line.trim() == "<Following userId=" + ((req.query.userId != undefined) ? req.query.userId : userId) + " followerUserId=" + req.body.followedUserId + ">") {
                        isFollowing = true
                        break
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    if (isFollowing == true) {
                        var filecontent = filesystem.readFileSync(RBDFpath, "utf8")
                        filesystem.unlinkSync(RBDFpath)
                        if (req.query.userId != undefined) {
                            filesystem.writeFileSync(RBDFpath, filecontent.replace("<Following userId=" + req.query.userId + " followerUserId=" + req.body.followedUserId + ">\r\n", ""))
                        }
                        else {
                            filesystem.writeFileSync(RBDFpath, filecontent.replace("<Following userId=" + userId + " followerUserId=" + req.body.followedUserId + ">\r\n", ""))
                        }
                    }
                }
                else {
                    res.status(500).end()
                    return
                }
            }
            else {
                res.status(200).send("{\"success\":false, \"message\": \"Server Error\"}")
                return
            }
            res.status(200).send("{\"success\":true, \"message\": \"Success\"}")
        }
        else {
            res.status(200).send("{\"success\":true, \"message\": \"Success\"}")
        }
    }
})

app.get("/assets/:id/versions", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var games = filesystem.existsSync("./games.json") ? filesystem.readFileSync("./games.json", "utf8") : "[]"
    var gamesjson = JSON.parse(games)

    if (gamesjson.length > 0) {
        var found = false
        gamesjson.forEach((game) => {
            if (game["rootPlaceId"] == req.params.id) {
                found = true
                res.status(200).send("[{\"Id\": " + game["id"] + ", \"AssetId\":" + req.params.id + ", \"VersionNumber\":1, \"RawContentId\":" + req.params.id + ", \"ParentAssetVersionId\": " + req.params.id + ", \"CreatorType\":1, \"CreatorTargetId\": " + game["creatorTargetId"] + ", \"CreatingUniverseId\": null, \"Created\": \"" + game["created"] + "\",\"Updated\": \"" + game["updated"] + "\"}]")
                return
            }
        })
        if (found == false) res.status(200).send("[{\"Id\": " + req.params.id + ", \"AssetId\":0, \"VersionNumber\":1, \"RawContentId\":0, \"ParentAssetVersionId\": 0, \"CreatorType\":1, \"CreatorTargetId\": " + userId + ", \"CreatingUniverseId\": null, \"Created\": \"2015-07-13T11:51:12.9073098-05:00\",\"Updated\": \"2015-07-13T11:51:12.9073098-05:00\"}]")
    }
    else {
        res.status(200).send("[{\"Id\": " + req.params.id + ", \"AssetId\":0, \"VersionNumber\":1, \"RawContentId\":0, \"ParentAssetVersionId\": 0, \"CreatorType\":1, \"CreatorTargetId\": " + userId + ", \"CreatingUniverseId\": null, \"Created\": \"2015-07-13T11:51:12.9073098-05:00\",\"Updated\": \"2015-07-13T11:51:12.9073098-05:00\"}]")
    }

})

app.get("/user/get-friendship-count", async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    if (joining) {
        try {
            var options = {
                host: ip,
                port: 80,
                path: "/user/get-friendship-count" + (req.query.userId != undefined ? "?userId=" + req.query.userId : ""),
                method: "GET",
                headers: {
                    "Cookie": req.headers["cookie"]
                }
            }

            http.get(options, (res1) => {
                res1.setEncoding("utf-8")
                var data = ""
                res1.on("data", (chunk) => {
                    data += chunk
                })
                res1.on("end", () => {
                    res.status(res1.statusCode).send(data)
                })
            })
        } catch {
            res.status(500).end()
        }
    }
    else {
        var originUserId = 0
        if (req.headers["cookie"] != undefined) {
            //incase there's other cookies as well
            if (req.headers["cookie"].includes(';')) {
                var regex1 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)(;)")
                var match1 = regex1.exec(req.headers["cookie"])

                if (match1 != null && match1.length > 0) {
                    var ROBLOSECURITYextracted = match1[0].slice(15, match1[0].length - 1)
                    var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)

                    if (typeof (extractedUserId) == "number") {
                        originUserId = extractedUserId
                    }
                    else {
                        if (req.query.userId == undefined) {
                            res.status(401).json({ success: false, message: "Failure" })
                            return
                        }
                    }
                }
                else {
                    res.status(401).json({ success: false, message: "Failure" })
                    return
                }
            }
            else {

                var regex2 = new RegExp("\.ROBLOSECURITY=(_\|WARNING:-DO-NOT-SHARE-THIS\.--Sharing-this-will-allow-someone-to-log-in-as-you-and-to-steal-your-ROBUX-and-items\.\|_)(.*)")
                var match = regex2.exec(req.headers["cookie"])

                if (match != null && match.length > 0) {
                    var ROBLOSECURITYextracted = match[0].slice(15, match[0].length)
                    var extractedUserId = getUserIdfromROBLOSECURITY(ROBLOSECURITYextracted)
                    if (typeof (extractedUserId) == "number") {
                        originUserId = extractedUserId
                    }
                    else {
                        if (req.query.userId == undefined) {
                            res.status(401).json({ success: false, message: "Failure" })
                            return
                        }
                    }
                }
                else {
                    res.status(401).json({ success: false, message: "Failure" })
                    return
                }
            }
        }
        else {
            if (req.query.userId == undefined) {
                res.status(401).json({ success: false, message: "Failure" })
                return
            }
        }
        var verified = false
        var friendsExistsList = []
        var count = 0
        if (enableFriendships == true && RBDFpath != "" && RBDFpath.endsWith(".rbdf")) {
            if (filesystem.existsSync(RBDFpath)) {
                const stream = filesystem.createReadStream(RBDFpath)

                const rl = readline.createInterface({
                    input: stream,
                    crlfDelay: Infinity
                })

                for await (const line of rl) {
                    if (line == "RBDF==") {
                        verified = true
                    }
                    else {
                        if (line.startsWith("<Friendship")) {
                            if (line.includes("Receiver=" + (req.query.userId == "undefined" || req.query.userId == undefined ? originUserId : req.query.userId) + " ") || line.includes("Sender=" + (req.query.userId == "undefined" || req.query.userId == undefined ? originUserId : req.query.userId) + ">")) {
                                var matchvalue = new RegExp("<Friendship Receiver\=(.*?) Sender\=(.*?)>")
                                var matches = matchvalue.exec(line)
                                if (matches != null && matches.length > 0) {
                                    if (isNumeric(matches[1]) && isNumeric(matches[2])) {
                                        if (matches[1] == (req.query.userId == "undefined" || req.query.userId == undefined ? originUserId : req.query.userId)) {
                                            if (friendsExistsList.includes((matches[2])) == false) {
                                                count++
                                            }
                                        }
                                        else {
                                            if (friendsExistsList.includes((matches[1])) == false) {
                                                count++
                                            }
                                        }
                                    }
                                }

                            }
                        }
                    }
                }
                stream.destroy()
                rl.close()
                if (verified == true) {
                    res.status(200).json({ success: true, message: "Success", count: count })
                }
                else {
                    res.status(500).end()
                }
            }
            else {
                res.status(200).send("{\"success\": true, \"message\": \"Success\", \"count\": 0}")
            }
        }
        else {
            res.status(200).send("{\"success\": true, \"message\": \"Success\", \"count\": 0}")
        }
    }
})

app.post("/user/request-friendship", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"success\":true, \"message\":\"Success\"}")
})

app.post("/v1/batch", (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.setHeader("cache-control", "no-cache")
    var unfinishedstring = "{ \"data\": ["
    if (Array.isArray(req.body)) {
        var keys = Object.keys(req.body)
        var keyslength = keys.length

        if (keyslength > 100) {
            res.status(413).json({ errors: [{ code: 413, message: "Request too large" }] })
            return
        }

        for (var i = 0; i != keyslength; i++) {
            if (req.body[i]["type"] == "AvatarHeadShot") {
                if (i + 1 == keyslength) {
                    unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://reblox.zip/headshot-thumbnail/image?userId=" + req.body[i].targetId + "\", \"version\": \"TN3\" }"
                }
                else {
                    unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://reblox.zip/headshot-thumbnail/image?userId=" + req.body[i].targetId + "\", \"version\": \"TN3\" },"
                }
            }
            else if (req.body[i]["type"] == "Avatar") {
                if (i + 1 == keyslength) {
                    unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://reblox.zip/Thumbs/Avatar.ashx?userId=" + req.body[i].targetId + "\", \"version\": \"TN3\" }"
                }
                else {
                    unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://reblox.zip/Thumbs/Avatar.ashx?userId=" + req.body[i].targetId + "\", \"version\": \"TN3\" },"
                }
            }
            else if (req.body[i]["type"] == "GameIcon") {
                if (filesystem.existsSync("./games.json")) {
                    var json = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

                    var found = false
                    json.forEach((game) => {
                        if (game["id"] == req.body[i]["targetId"]) {
                            found = true
                            if (filesystem.existsSync("./icons/" + game["rootPlaceId"] + ".png")) {
                                if (i + 1 == keyslength) {
                                    unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://www.reblox.zip/Thumbs/GameIcon.ashx/?assetId=" + game["rootPlaceId"] + "&wd=700&ht=700&fmt=png\", \"version\": \"TN3\" }"
                                }
                                else {
                                    unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://www.reblox.zip/Thumbs/GameIcon.ashx/?assetId=" + game["rootPlaceId"] + "&wd=700&ht=700&fmt=png\", \"version\": \"TN3\" },"
                                }
                            }
                            return
                        }
                    })

                    if (found == false) {
                        if (i + 1 == keyslength) {
                            unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://assetgame.reblox.zip/gameicon.png\", \"version\": \"TN3\" }"
                        }
                        else {
                            unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://assetgame.reblox.zip/gameicon.png\", \"version\": \"TN3\" },"
                        }
                    }
                }
                else {
                    if (i + 1 == keyslength) {
                        unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://assetgame.reblox.zip/gameicon.png\", \"version\": \"TN3\" }"
                    }
                    else {
                        unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://assetgame.reblox.zip/gameicon.png\", \"version\": \"TN3\" },"
                    }
                }
            }
            else if (req.body[i]["type"] == "Asset") {
                if (i + 1 == keyslength) {
                    unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://assetgame.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + req.body[i]["targetId"] + "&wd=" + req.body[i]["size"].split("x")[0] + "&ht=" + req.body[i]["size"].split("x")[1] + "&fmt=png\", \"version\": \"TN3\" }"
                }
                else {
                    unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://assetgame.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + req.body[i]["targetId"] + "&wd=" + req.body[i]["size"].split("x")[0] + "&ht=" + req.body[i]["size"].split("x")[1] + "&fmt=png\", \"version\": \"TN3\" },"
                }
            }
            else if (req.body[i]["type"] == "AutoGeneratedAsset") {
                if (i + 1 == keyslength) {
                    unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://assetgame.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + req.body[i]["targetId"] + "&wd=" + req.body[i]["size"].split("x")[0] + "&ht=" + req.body[i]["size"].split("x")[1] + "&fmt=png\", \"version\": \"TN3\" }"
                }
                else {
                    unfinishedstring += " {\"requestId\": \"" + req.body[i].requestId + "\", \"errorCode\": 0, \"errorMessage\": \"\", \"targetId\": " + req.body[i].targetId + ", \"state\": \"Completed\", \"imageUrl\": \"http://assetgame.reblox.zip/Game/Tools/ThumbnailAsset.ashx?aid=" + req.body[i]["targetId"] + "&wd=" + req.body[i]["size"].split("x")[0] + "&ht=" + req.body[i]["size"].split("x")[1] + "&fmt=png\", \"version\": \"TN3\" },"
                }
            }
            else {
                console.log("\x1b[34m%s\x1b[0m", "<STUB> Unknown type: " + req.body[i]["type"])
            }
        }
        res.status(200).send(unfinishedstring + " ] }")
    }
    else {
        res.status(400).send("{\"errors\":[{\"code\": 1, \"message\": \"Request is not in the correct format\"}]}")
    }
})

app.get("/headshot-thumbnail/image", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("Content-disposition", "attachment; filename=\"headshot.png\"")
    if (joining) {
        var options = {
            host: ip,
            port: 80,
            path: req.originalUrl,
            method: "GET"
        }
        http.get(options, (res1) => {
            var data = []

            res1.on("data", (chunk) => {
                data.push(chunk)
            })

            res1.on("end", () => {
                var buffer = Buffer.concat(data)

                res.status(res1.statusCode).send(buffer)
            })
        })
    }
    else {
        if (req.query.userId != undefined && isNumeric(req.query.userId)) {
            if (filesystem.existsSync("./clothes/" + req.query.userId + ".json")) {
                var json = JSON.parse(filesystem.readFileSync("./clothes/" + req.query.userId + ".json"))
                if (json["base64HeadShot"] != undefined && json["base64HeadShot"] != "") {
                    res.status(200).send(Buffer.from(json["base64HeadShot"], "base64"))
                }
                else {
                    res.status(200).send(filesystem.readFileSync(assetfolder + "/headshot.png"))
                }
            }
            else {
                res.status(200).send(filesystem.readFileSync(assetfolder + "/headshot.png"))
            }
        }
        else if (req.query.username != undefined) {
            var path2 = path.resolve(decodeURIComponent(req.query.username))
            var found = false
            if (path2.startsWith(__dirname)) {
                memoryUsers.forEach((user) => {
                    if (user["username"] == decodeURIComponent(req.query.username)) {
                        if (user["userId"] != undefined) {
                            found = true
                            if (filesystem.existsSync("./clothes/" + user["userId"] + ".json")) {
                                var json = JSON.parse(filesystem.readFileSync("./clothes/" + user["userId"] + ".json"))
                                if (json["base64HeadShot"] != undefined && json["base64HeadShot"] != "") {
                                    res.status(200).send(Buffer.from(json["base64HeadShot"], "base64"))
                                }
                                else {
                                    res.status(200).send(filesystem.readFileSync(assetfolder + "/headshot.png"))
                                }
                            }
                            else {
                                res.status(200).send(filesystem.readFileSync(assetfolder + "/headshot.png"))
                            }
                            return
                        }
                    }
                })

                if (found == false) {
                    res.status(200).send(filesystem.readFileSync(assetfolder + "/headshot.png"))
                }
            }
            else {
                res.status(200).send(filesystem.readFileSync(assetfolder + "/headshot.png"))
            }
        }
        else {
            res.status(200).send(filesystem.readFileSync(assetfolder + "/headshot.png"))
        }
    }
})

app.get("/headshot-thumbnail/json", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (req.query.userId != undefined && isNumeric(req.query.userId)) {
        res.status(200).send("{\"Url\":\"http://www.reblox.zip/headshot-thumbnail/image?userId=" + req.query.userId + "\", \"Final\": true}")
    }
    else if (req.query.username != undefined) {
        res.status(200).send("{\"Url\":\"http://www.reblox.zip/headshot-thumbnail/image?username=" + encodeURIComponent(req.query.username) + "\", \"Final\": true}")
    }
    else {
        res.status(200).send("{\"Url\":\"http://www.reblox.zip/headshot-thumbnail/image\", \"Final\": true}")
    }
})

app.get("/v1/locales", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"data\": [{\"locale\":{\"id\":1, \"locale\":\"en_us\", \"name\": \"English (United States)\", \"nativeName\":\"English (United States)\",\"language\":{\"id\":41,\"name\":\"English\",\"nativeName\":\"English\",\"languageCode\":\"en\", \"isRightToLeft\": false}},\"isEnabledForFullExperience\":true,\"IsEnabledForSignupAndLogin\":true,\"IsEnabledForInGameUgc\":true}]}")
})

app.post("/v1/logout", (_, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{}")
})

app.post("/v2/usernames/validate", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (req.body.username == username) {
        res.status(200).send("{\"code\": 1, \"message\": \"Username is already in use\"}")
    }
    else {
        res.status(200).send("{\"code\": 0, \"message\": \"Username is valid\"}")
    }
})

app.post("/v2/passwords/validate", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (req.body.password.includes(req.body.username)) {
        res.status(200).send("{\"code\": 7, \"message\": \"Password shouldn't be too similar to your username.\"}")
    }
    else {
        res.status(200).send("{\"code\": 0, \"message\": \"Password is valid\"}")
    }
})

app.post("/auth-token-service/v1/login/create", (_, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"code\": \"" + makeid(6) + "\", \"status\": \"Created\", \"privateKey\": \"" + randomUUID() + "\", \"expirationTime\": \"2099-10-08T02:11:17.0067287\", \"imagePath\": null}")
})

app.post("/auth-token-service/v1/login/cancel", (_, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{}")
})

app.post("/auth-token-service/v1/login/status", (_, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"status\": \"Created\", \"expirationTime\": \"2099-10-08T02:11:17.0067287\", \"accountName\": null, \"accountPictureUrl\": null}")
})

app.get("/v1/game-localization-roles/games/:id/current-user/roles", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")
    if (filesystem.existsSync("./games.json")) {
        var json = JSON.parse(filesystem.readFileSync("./games.json", "utf8"))

        var found = false
        json.forEach((game) => {
            if (game["id"] == req.params.id && game["creatorTargetId"] == userId) {
                found = true
                res.status(200).send("{\"data\": [ \"owner\" ]}")
            }
        })

        if (found == false) res.status(200).send("{\"data\": []}")
    }
    else {
        res.status(200).send("{\"data\": []}")
    }
})

app.get("/v2/users/:userid/groups/roles", (_, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.status(200).send("{\"data\":[]}")
})

app.get("/v2/users/:id/inventory/:typeid", (_, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")

    res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": []}") //STUB
})

app.get("/v2/users/:id/inventory/", (_, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")

    res.status(200).send("{\"previousPageCursor\": null, \"nextPageCursor\": null, \"data\": []}") //STUB
})

app.get("/autocomplete-avatar/v2/suggest", (req, res) => {
    res.setHeader("cache-control", "no-cache")
    res.setHeader("content-type", "application/json; charset=utf-8")

    res.status(200).send("{\"Args\": {\"Prefix\": " + (req.query.prefix == undefined ? "null" : "\"" + req.query.prefix + "\"") + ", \"Limit\": " + (isNumeric(req.query.limit) ? req.query.limit : 10) + ", \"Algo\": null}, \"Data\": []}")
})

app.get("/users/:id/profile", (_, res) => {
    res.setHeader("cache-control", "no-cache")

    res.status(200).send("<pre>*insert profile here*</pre>")
})

if (renderAvatar) {
    app.post("/avatar/setImage", (req, res) => {
        if (req.ip == "::ffff:127.0.0.1" || req.ip == "::1") {
            if (typeof (req.body["image"]) == "string") {
                if (req.body["type"] == "fullbody") {
                    if (allowTCPLauncher) {
                        var client
                        if (disableTCPAuth == true) {
                            client = new Socket()
                        }
                        else {
                            client = new LauncherSocket()
                        }

                        var options = {
                            host: "127.0.0.1",
                            port: 50355
                        }
                        if (debuglevel == 2 && verbose == true) {
                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connecting to 127.0.0.1:50355")
                        }
                        client.connect(options, () => {
                            if (verbose == true) {
                                if (debuglevel == 2) {
                                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connection to 127.0.0.1:50355 successful!")
                                }
                                else {
                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Connected to the launcher via TCP!")
                                }
                            }
                            var data = []
                            client.on("data", (chunk) => {
                                data.push(chunk)
                            })

                            client.on("end", () => {
                                if (Buffer.concat(data).toString("utf-8") != "invalid" && Buffer.concat(data).toString("utf-8") != "") {
                                    if (verbose) console.log("\x1b[34m%s\x1b[0m", "<INFO> The image has been successfully sent to the launcher!");
                                    res.status(200).end()
                                }
                                else {
                                    if (verbose == true) {
                                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending image to the launcher is unsuccessful, please try again.")
                                    }
                                    res.status(500).end()
                                }
                            })
                        })
                        if (debuglevel == 2 && verbose == true) {
                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending data from RCCService* to launcher")
                        }
                        client.write(Buffer.concat([Buffer.from((276312498).toString(16), "hex"), Buffer.from(req.body["final"] == true ? "FCFB" : "CFB", "utf8"), zlib.gzipSync(Buffer.from(req.body["image"], "utf8"))]))
                        if (debuglevel == 2 && verbose == true) {
                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Ending writable stream to the server")
                        }
                        client.end()
                    }
                    else {
                        console.log("\x1b[31m%s\x1b[0m", "<ERROR> You can't contact the launcher as TCP communication is disabled by command line. Please remove --disableTCP from your command line and restart the server!")
                    }
                }
                else if (req.body["type"] == "headshot") {
                    if (allowTCPLauncher) {
                        var client
                        if (disableTCPAuth == true) {
                            client = new Socket()
                        }
                        else {
                            client = new LauncherSocket()
                        }

                        var options = {
                            host: "127.0.0.1",
                            port: 50355
                        }
                        if (debuglevel == 2 && verbose == true) {
                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connecting to 127.0.0.1:50355")
                        }
                        client.connect(options, () => {
                            if (verbose == true) {
                                if (debuglevel == 2) {
                                    console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Connection to 127.0.0.1:50355 successful!")
                                }
                                else {
                                    console.log("\x1b[34m%s\x1b[0m", "<INFO> Connected to the launcher via TCP!")
                                }
                            }
                            var data = []
                            client.on("data", (chunk) => {
                                data.push(chunk)
                            })

                            client.on("end", () => {
                                if (Buffer.concat(data).toString("utf-8") != "invalid" && Buffer.concat(data).toString("utf-8") != "") {
                                    if (verbose) console.log("\x1b[34m%s\x1b[0m", "<INFO> The image has been successfully sent to the launcher!");
                                    res.status(200).end()
                                }
                                else {
                                    if (verbose == true) {
                                        console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending image to the launcher is unsuccessful, please try again.")
                                    }
                                    res.status(500).end()
                                }
                            })
                        })
                        if (debuglevel == 2 && verbose == true) {
                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Sending data from RCCService* TO launcher")
                        }
                        client.write(Buffer.concat([Buffer.from((276312498).toString(16), "hex"), Buffer.from(req.body["final"] == true ? "FCHS" : "CHS", "utf8"), zlib.gzipSync(Buffer.from(req.body["image"], "utf8"))]))
                        if (debuglevel == 2 && verbose == true) {
                            console.log("\x1b[34m%s\x1b[0m", "<DEBUG> Ending writable stream to the server")
                        }
                        client.end()
                    }
                    else {
                        console.log("\x1b[31m%s\x1b[0m", "<ERROR> You can't contact the launcher as TCP communication is disabled by command line. Please remove --disableTCP from your command line and restart the server!")
                    }
                }
                else {
                    res.status(400).end()
                }
            }
            else {
                res.status(400).end()
            }
        }
        else {
            res.status(403).end()
        }
    })
}

app.use((req, res) => {
    // res.setHeader("cache-control", "no-cache")
    res.status(501).end();
    if (debuglevel == 2 && verbose == true) {
        console.log("\x1b[32m%s\x1b[0m", "<DEBUG> Header of the request:")
        console.log(req.headers)
    }

    console.log("\x1b[33m%s\x1b[0m", "<WARN> NOT IMPLEMENTED: \"" + req.protocol + "://" + req.get("host") + req.originalUrl + "\" (" + req.method + ")")
    if (req.method == "POST") {
        console.log("\x1b[33m%s\x1b[0m", "<WARN> Request Body:\n" + toString(req.body))
    }
    else if (req.method == "PUT") {
        console.log("\x1b[33m%s\x1b[0m", "<WARN> Request Body:\n" + toString(req.body))
    }
    else if (req.method == "PATCH") {
        console.log("\x1b[33m%s\x1b[0m", "<WARN> Request Body:\n" + toString(req.body))
    }
});

function listen(server, port, label) {
    return new Promise((resolve, reject) => {
        server.once("error", reject)
        server.listen(port, () => {
            server.removeListener("error", reject)
            console.log("\x1b[32m%s\x1b[0m", "<INFO> Started a " + label + " server at port " + port)
            resolve()
        })
    })
}

; (async () => {
    try {
        const pending = [listen(app, 80, "HTTP")]
        if (enableHTTPS) {
            const options = {
                ca: filesystem.readFileSync("./../../../ca.pem"), //CHANGE THIS WHEN YOU USE THIS IN A DIFFERENT DIRECTORY!
                key: filesystem.readFileSync("cert-key.pem"),
                cert: filesystem.readFileSync("cert.pem")
            }

            pending.push(listen(https.createServer(options, app), 443, "HTTPS"))
        }
        await Promise.all(pending)
        if (launcher) console.log("@@RELIVE_READY")
    } catch (e) {
        console.log("\x1b[31m%s\x1b[0m", "<ERROR> Server failed to start: " + e.message)
        if (launcher) console.log("@@RELIVE_FATAL " + (e.code || "") + " " + e.message)
        setTimeout(() => process.exit(1), 100)
    }
})()

