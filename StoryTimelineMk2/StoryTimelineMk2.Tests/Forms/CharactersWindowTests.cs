using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Forms;

namespace StoryTimelineMk2.Tests.Forms;

/// <summary>
/// The characters window, as built before anything is shown, now on WebViewForm: the same title,
/// size and dark frames as before the move, centred, taking drops (portraits), and told its ids
/// either in its address or, when its page was loaded while warming, by SetCharactersContext.
/// </summary>
public class CharactersWindowTests
{
    private static readonly Color Navy = Color.FromArgb(15, 23, 42);

    [Fact]
    public void ItIsACentredBorderlessWindowAroundOneBrowser()
    {
        using var form = new f_Characters();

        Assert.Equal("Characters", form.Text);
        Assert.Equal("f_Characters", form.Name);
        Assert.Equal(FormBorderStyle.None, form.FormBorderStyle);
        Assert.Equal(FormStartPosition.CenterScreen, form.StartPosition);
        Assert.Equal(new Size(1180, 840), form.ClientSize);
        var browser = Assert.Single(form.Controls.OfType<WebView2>());
        Assert.Equal(DockStyle.Fill, browser.Dock);
        Assert.True(browser.AllowExternalDrop);
        Assert.Equal(Navy, browser.DefaultBackgroundColor);
        Assert.Equal(Navy, form.BackColor);
    }

    [Fact]
    public void ThePageIsToldTheTimelineAndOnlyACharacterItWasGiven()
    {
        using var form = new f_Characters { TimelineId = 4 };
        Assert.Equal("?timelineId=4", form.Query);
        form.CharacterId = "";
        Assert.Equal("?timelineId=4", form.Query);
        form.CharacterId = "c 1&x";
        Assert.Equal("?timelineId=4&characterId=c%201%26x", form.Query);
    }

    [Fact]
    public void APageLoadedEarlyIsHandedTheSameIdsAsSetCharactersContext()
    {
        using var form = new f_Characters { TimelineId = 4 };
        Assert.Equal("""{"action":"SetCharactersContext","payload":{"timelineId":4,"characterId":null}}""", form.ContextMessage);
        form.CharacterId = "c1";
        Assert.Equal("""{"action":"SetCharactersContext","payload":{"timelineId":4,"characterId":"c1"}}""", form.ContextMessage);
    }

    [Fact]
    public void AWindowWithoutAContextActionIsNeverLoadedEarly()
    {
        using var form = new f_Map();
        Assert.Null(form.ContextAction);
    }
}
