using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Forms;

namespace StoryTimelineMk2.Tests.Forms;

/// <summary>
/// The relations window, as built before anything is shown, now on WebViewForm: the same title,
/// size and dark frames as before the move, centred, taking drops, and told its ids either in its
/// address or, when its page was loaded while warming, by SetRelationsContext. The family tree is
/// the same window with <c>TreeOnly</c>, which only its address carries (it is never warmed).
/// </summary>
public class RelationsWindowTests
{
    private static readonly Color Navy = Color.FromArgb(15, 23, 42);

    [Fact]
    public void ItIsACentredBorderlessWindowAroundOneBrowser()
    {
        using var form = new f_Relations();

        Assert.Equal("Relations", form.Text);
        Assert.Equal("f_Relations", form.Name);
        Assert.Equal(FormBorderStyle.None, form.FormBorderStyle);
        Assert.Equal(FormStartPosition.CenterScreen, form.StartPosition);
        Assert.Equal(new Size(1280, 860), form.ClientSize);
        var browser = Assert.Single(form.Controls.OfType<WebView2>());
        Assert.Equal(DockStyle.Fill, browser.Dock);
        Assert.True(browser.AllowExternalDrop);
        Assert.Equal(Navy, browser.DefaultBackgroundColor);
        Assert.Equal(Navy, form.BackColor);
    }

    [Fact]
    public void ThePageIsToldTheTimelineACharacterItWasGivenAndWhetherItIsTheFamilyTree()
    {
        using var form = new f_Relations { TimelineId = 3 };
        Assert.Equal("?timelineId=3", form.Query);
        form.CharacterId = "";
        Assert.Equal("?timelineId=3", form.Query);
        form.CharacterId = "c 1&x";
        Assert.Equal("?timelineId=3&characterId=c%201%26x", form.Query);
        form.TreeOnly = true;
        Assert.Equal("?timelineId=3&characterId=c%201%26x&only=tree", form.Query);
        form.CharacterId = null;
        Assert.Equal("?timelineId=3&only=tree", form.Query);
    }

    [Fact]
    public void APageLoadedEarlyIsHandedTheSameIdsAsSetRelationsContext()
    {
        using var form = new f_Relations { TimelineId = 3 };
        Assert.Equal("""{"action":"SetRelationsContext","payload":{"timelineId":3,"characterId":null}}""", form.ContextMessage);
        form.CharacterId = "c1";
        Assert.Equal("""{"action":"SetRelationsContext","payload":{"timelineId":3,"characterId":"c1"}}""", form.ContextMessage);
    }

    [Fact]
    public void ReRootingATreeWhosePageIsNotUpYetIsANoOp()
    {
        using var form = new f_Relations { TreeOnly = true };
        form.ShowTree("c1");   // no router before Load: nothing to send it through, and no throw
    }
}
