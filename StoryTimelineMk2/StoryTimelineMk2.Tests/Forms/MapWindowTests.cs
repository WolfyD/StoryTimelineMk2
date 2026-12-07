using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Forms;

namespace StoryTimelineMk2.Tests.Forms;

/// <summary>
/// The map window, as built before anything is shown, now on WebViewForm: the same title, size and
/// dark frames as before the move, centred, and taking drops (pictures dragged onto the map).
/// </summary>
public class MapWindowTests
{
    private static readonly Color Navy = Color.FromArgb(15, 23, 42);

    [Fact]
    public void ItIsACentredBorderlessWindowAroundOneBrowser()
    {
        using var form = new f_Map();

        Assert.Equal("Map", form.Text);
        Assert.Equal("f_Map", form.Name);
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
    public void ThePageIsToldTheTimelineAndOnlyTheMapPlaceAndCharacterItWasGiven()
    {
        using var form = new f_Map { TimelineId = 2 };
        Assert.Equal("?timelineId=2", form.Query);
        form.MapId = "";
        form.LocationId = "";
        form.CharacterId = "";
        Assert.Equal("?timelineId=2", form.Query);
        form.MapId = "m 1";
        Assert.Equal("?timelineId=2&mapId=m%201", form.Query);
        form.LocationId = "l&2";
        Assert.Equal("?timelineId=2&mapId=m%201&locationId=l%262", form.Query);
        form.CharacterId = "c=3";
        Assert.Equal("?timelineId=2&mapId=m%201&locationId=l%262&characterId=c%3D3", form.Query);
        form.MapId = null;
        form.LocationId = null;
        Assert.Equal("?timelineId=2&characterId=c%3D3", form.Query);
    }
}
