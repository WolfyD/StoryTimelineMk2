using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Database;
using StoryTimelineMk2.Forms;

namespace StoryTimelineMk2.Tests.Forms;

/// <summary>
/// The timeline window, as built before anything is shown, now on WebViewForm: the same size and
/// dark frames as before the move, placed by Windows until the timeline has a place of its own,
/// taking drops, and told its timeline in its address (cold) or as SetTimelineId (pre-navigated).
/// </summary>
public class TimelineWindowTests
{
    private static readonly Color Navy = Color.FromArgb(15, 23, 42);

    [Fact]
    public void ItIsABorderlessWindowAroundOneBrowserPlacedByWindows()
    {
        using var form = new f_Timeline();

        Assert.Equal("f_Timeline", form.Text);
        Assert.Equal("f_Timeline", form.Name);   // NotifyTimelineClosing and the close path look for it
        Assert.Equal(FormBorderStyle.None, form.FormBorderStyle);
        Assert.Equal(FormStartPosition.WindowsDefaultLocation, form.StartPosition);
        Assert.Equal(new Size(982, 623), form.ClientSize);
        var browser = Assert.Single(form.Controls.OfType<WebView2>());
        Assert.Equal(DockStyle.Fill, browser.Dock);
        Assert.True(browser.AllowExternalDrop);
        Assert.Equal(Navy, browser.DefaultBackgroundColor);
        Assert.Equal(Navy, form.BackColor);
    }

    [Fact]
    public void ItsAddressCarriesTheTimelineAReferenceAndACharacter()
    {
        using var form = new f_Timeline { TimelineId = 4 };
        Assert.Equal("?id=4", form.Query);
        form.ReadOnly = true;
        Assert.Equal("?id=4&readOnly=1", form.Query);
        form.CharacterId = "c 1&x";
        Assert.Equal("?id=4&readOnly=1&characterId=c%201%26x", form.Query);
        form.CharacterId = "";
        Assert.Equal("?id=4&readOnly=1", form.Query);
    }

    [Fact]
    public void APreNavigatedPageIsHandedTheSameAsSetTimelineId()
    {
        using var form = new f_Timeline { TimelineId = 4 };
        Assert.Equal("""{"action":"SetTimelineId","payload":{"id":4,"readOnly":false,"characterId":null}}""", form.ContextMessage);
        form.ReadOnly = true;
        form.CharacterId = "c1";
        Assert.Equal("""{"action":"SetTimelineId","payload":{"id":4,"readOnly":true,"characterId":"c1"}}""", form.ContextMessage);
    }

    [Theory]   // the settings dialog and F10: the scale when custom scaling is on and real, else 100%
    [InlineData(true, 1.25f, 1.25)]
    [InlineData(false, 1.25f, 1.0)]
    [InlineData(true, 0f, 1.0)]
    public void SavedSettingsSetItsZoom(bool on, float scale, double expected)
    {
        using var form = new f_Timeline();
        form.ApplyZoom(new SettingsItem { UseCustomScaling = on, CustomScale = scale });   // no page yet: nothing to tell
        Assert.Equal(expected, Assert.Single(form.Controls.OfType<WebView2>()).ZoomFactor, 3);
    }
}
