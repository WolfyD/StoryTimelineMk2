using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;

namespace StoryTimelineMk2.Tests.Bridge;

/// <summary>
/// The bridge's action names, read from the source itself: the `case "X"` labels of the two
/// switches, the handler keys of the browser host, and every name the page sends. A hand-kept
/// list drifted by some forty actions before this replaced it.
/// </summary>
internal static class BridgeSource
{
    private static string Root([CallerFilePath] string here = "") =>
        Path.GetFullPath(Path.Combine(Path.GetDirectoryName(here)!, "..", ".."));

    private static string Read(params string[] parts) => File.ReadAllText(Path.Combine([Root(), .. parts]));

    private static SortedSet<string> Cases(string text) =>
        new(Regex.Matches(text, @"case\s+""([A-Za-z]+)""\s*:").Select(m => m.Groups[1].Value));

    internal static readonly SortedSet<string> DataCases = Cases(
        string.Concat(Directory.GetFiles(Path.Combine(Root(), "StoryTimeline.Data", "Bridge"), "DataActions*.cs")
            .Select(File.ReadAllText)));

    internal static readonly SortedSet<string> HostCases = Cases(Read("Bridge", "MessageRouter.cs"));

    /// <summary>The keys of browserHost.ts's `handlers` table: the browser build's stand-in for MessageRouter.</summary>
    internal static readonly SortedSet<string> BrowserHostHandlers = BrowserHandlers();

    private static SortedSet<string> BrowserHandlers()
    {
        string text = Read("Frontend", "src", "bridge", "browserHost.ts");
        int start = text.IndexOf("const handlers", StringComparison.Ordinal);
        int end = text.IndexOf("export function handles", start, StringComparison.Ordinal);
        Assert.True(start >= 0 && end > start, "browserHost.ts no longer has a `const handlers` table");
        return new(Regex.Matches(text[start..end], @"^\t(?:async\s+)?([A-Z][A-Za-z]+)\s*[:(]", RegexOptions.Multiline)
            .Select(m => m.Groups[1].Value));
    }

    /// <summary>Every action name the page sends: request/send/sendRequest, the browser host's
    /// backend(), and the second argument of its pickUploadThen().</summary>
    internal static readonly SortedSet<string> SentByPage = Sent();

    private static SortedSet<string> Sent()
    {
        string src = Path.Combine(Root(), "Frontend", "src");
        string test = Path.Combine(src, "test") + Path.DirectorySeparatorChar;
        var names = new SortedSet<string>();
        foreach (string file in Directory.EnumerateFiles(src, "*.*", SearchOption.AllDirectories))
        {
            if (file.StartsWith(test, StringComparison.OrdinalIgnoreCase)) continue;
            if (!file.EndsWith(".ts", StringComparison.Ordinal) && !file.EndsWith(".vue", StringComparison.Ordinal)) continue;
            string text = File.ReadAllText(file);
            foreach (Match m in Regex.Matches(text, @"\b(?:request|send|sendRequest|backend)\s*(?:<[\s\S]*?>)?\(\s*[""']([A-Za-z]+)[""']"))
                names.Add(m.Groups[1].Value);
            foreach (Match m in Regex.Matches(text, @"\bpickUploadThen\(\s*'[^']*'\s*,\s*[""']([A-Za-z]+)[""']"))
                names.Add(m.Groups[1].Value);
        }
        return names;
    }

    /// <summary>
    /// The payload keys each action's handler cannot do without: every <c>message.Payload.GetProperty("k")</c>,
    /// <c>message.Int("k")</c> and <c>message.Str("k")</c> in the method its <c>case "X": HandleX(message)</c> calls. <c>TryGetProperty</c> is optional and not
    /// counted. ponytail: a handler that reads the payload through a local, or inline in its case, is not
    /// seen; widen the parse if one of those ever drifts.
    /// </summary>
    internal static readonly Dictionary<string, SortedSet<string>> RequiredKeys = Required();

    private static Dictionary<string, SortedSet<string>> Required()
    {
        string text = string.Concat(Directory.GetFiles(Path.Combine(Root(), "StoryTimeline.Data", "Bridge"), "DataActions*.cs")
            .Select(File.ReadAllText)) + Read("Bridge", "MessageRouter.cs");
        var keys = new Dictionary<string, SortedSet<string>>();
        foreach (Match c in Regex.Matches(text, @"case\s+""([A-Za-z]+)""\s*:\s*(?:await\s+)?(Handle[A-Za-z]+)\(message\)"))
        {
            Match sig = Regex.Match(text, @"\b" + c.Groups[2].Value + @"\(BridgeMessage message\)\s*\{");
            if (!sig.Success) continue;
            string body = Balanced(text, sig.Index + sig.Length - 1);
            keys[c.Groups[1].Value] = new(Regex.Matches(body, @"message\.(?:Payload\.GetProperty|Int|Str)\(""([A-Za-z]+)""\)")
                .Select(m => m.Groups[1].Value));
        }
        return keys;
    }

    /// <summary>
    /// The top-level keys of every object literal the page sends with an action:
    /// <c>request('X', { a, b: 1 })</c>. A payload passed as a variable is not a literal and is skipped.
    /// </summary>
    internal static readonly List<(string Action, string File, SortedSet<string> Keys)> SentLiterals = Literals();

    private static List<(string, string, SortedSet<string>)> Literals()
    {
        string src = Path.Combine(Root(), "Frontend", "src");
        string test = Path.Combine(src, "test") + Path.DirectorySeparatorChar;
        var found = new List<(string, string, SortedSet<string>)>();
        foreach (string file in Directory.EnumerateFiles(src, "*.*", SearchOption.AllDirectories))
        {
            if (file.StartsWith(test, StringComparison.OrdinalIgnoreCase)) continue;
            if (!file.EndsWith(".ts", StringComparison.Ordinal) && !file.EndsWith(".vue", StringComparison.Ordinal)) continue;
            string text = File.ReadAllText(file);
            foreach (Match m in Regex.Matches(text, @"\b(?:request|send|sendRequest|backend)\s*(?:<[\s\S]*?>)?\(\s*[""']([A-Za-z]+)[""']\s*,\s*\{"))
            {
                string body = Balanced(text, m.Index + m.Length - 1);
                found.Add((m.Groups[1].Value, Path.GetFileName(file), TopLevelKeys(body[1..^1])));
            }
        }
        return found;
    }

    /// <summary>The text from the brace at <paramref name="open"/> to the one that closes it, both included.</summary>
    private static string Balanced(string text, int open)
    {
        int depth = 0;
        for (int i = open; i < text.Length; i++)
        {
            if (text[i] is '{' or '(' or '[') depth++;
            else if (text[i] is '}' or ')' or ']' && --depth == 0) return text[open..(i + 1)];
        }
        throw new InvalidOperationException("Unbalanced braces from offset " + open);
    }

    /// <summary><c>a, b: x, ...c, d(){}</c> → a, b, d: the keys at depth zero of an object literal's inside.</summary>
    private static SortedSet<string> TopLevelKeys(string inside)
    {
        var keys = new SortedSet<string>();
        int depth = 0;
        var part = new System.Text.StringBuilder();
        foreach (char ch in inside + ",")
        {
            if (ch is '{' or '(' or '[') depth++;
            else if (ch is '}' or ')' or ']') depth--;
            if (ch == ',' && depth == 0)
            {
                Match k = Regex.Match(part.ToString(), @"^\s*(?:(?://[^\n]*\n\s*)*)([A-Za-z_]\w*)\s*(?:[:,(]|$)");
                if (k.Success) keys.Add(k.Groups[1].Value);
                part.Clear();
            }
            else part.Append(ch);
        }
        return keys;
    }
}

public class BridgeActionListTests
{
    [Fact]
    public void TheSourceParseFindsTheActionsItShould()
    {
        // A parse that silently found nothing would make every test below pass.
        Assert.Contains("SaveItem", BridgeSource.DataCases);
        Assert.Contains("OpenTimeline", BridgeSource.HostCases);
        Assert.Contains("OpenTimeline", BridgeSource.BrowserHostHandlers);
        Assert.Contains("GetCalendarById", BridgeSource.SentByPage);          // a generic with parentheses in it
        Assert.Contains("GetTimelineRelations", BridgeSource.SentByPage);     // a generic over several lines
        Assert.Contains("PreviewImportDb", BridgeSource.SentByPage);          // pickUploadThen's second argument
        Assert.True(BridgeSource.SentByPage.Count > 100, $"only {BridgeSource.SentByPage.Count} sent actions found");
    }

    [Fact]
    public void EveryActionThePageSendsHasAHandler()
    {
        // Otherwise the request sits until its 30 s bridge timeout and then fails.
        var unanswered = BridgeSource.SentByPage
            .Except(BridgeSource.DataCases).Except(BridgeSource.HostCases).ToList();
        Assert.True(unanswered.Count == 0, "Nothing answers: " + string.Join(", ", unanswered));
    }

    [Fact]
    public void EveryKeyAHandlerNeedsIsSent()
    {
        // GetProperty on a missing key throws, and the page gets an error for an action that looked fine.
        Assert.True(BridgeSource.RequiredKeys.Count > 100, $"only {BridgeSource.RequiredKeys.Count} handlers parsed");
        Assert.Equal(["mapId"], BridgeSource.RequiredKeys["DeleteMap"]);
        Assert.Contains(BridgeSource.SentLiterals, l => l.Action == "OpenMapWindow" && l.Keys.SetEquals(["timelineId", "mapId", "locationId", "characterId", "toggle"]));

        var missing = BridgeSource.SentLiterals
            .Where(l => BridgeSource.RequiredKeys.ContainsKey(l.Action))
            .Select(l => (l.Action, l.File, Missing: BridgeSource.RequiredKeys[l.Action].Except(l.Keys).ToList()))
            .Where(l => l.Missing.Count > 0)
            .Select(l => $"{l.Action} in {l.File} leaves out {string.Join(", ", l.Missing)}")
            .ToList();
        Assert.True(missing.Count == 0, string.Join("\n", missing));
    }

    [Fact]
    public void NoActionIsHandledOnBothSides()
    {
        // DataActions goes first, so a host case with the same name is dead code.
        var both = BridgeSource.DataCases.Intersect(BridgeSource.HostCases).ToList();
        Assert.True(both.Count == 0, "Handled by DataActions and MessageRouter: " + string.Join(", ", both));
    }

    [Fact]
    public void EveryHandledActionIsSentBySomething()
    {
        var unsent = BridgeSource.DataCases.Union(BridgeSource.HostCases)
            .Except(BridgeSource.SentByPage).ToList();
        Assert.True(unsent.Count == 0, "Handled but never sent (dead, or sent in a way this parse misses): "
            + string.Join(", ", unsent));
    }

    [Fact]
    public void EveryHostActionThePageSendsAlsoWorksInTheBrowserBuild()
    {
        // In a browser tab there is no MessageRouter: a host action without a browserHost handler
        // goes to the server, which only has DataActions, and is never answered.
        var missing = BridgeSource.HostCases.Intersect(BridgeSource.SentByPage)
            .Except(BridgeSource.BrowserHostHandlers).ToList();
        Assert.True(missing.Count == 0, "No browser-build handler: " + string.Join(", ", missing));
    }

    [Fact]
    public void TheBrowserHostHandlesNothingTheDesktopHostDoesNot()
    {
        var extra = BridgeSource.BrowserHostHandlers.Except(BridgeSource.HostCases).ToList();
        Assert.True(extra.Count == 0, "browserHost.ts handles actions MessageRouter does not: " + string.Join(", ", extra));
    }
}
