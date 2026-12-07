using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Forms;

namespace StoryTimelineMk2.Tests.Forms;

/// <summary>
/// The item editor, as built before anything is shown, now on WebViewForm: the same title, size and
/// dark frames as before the move, centred, taking drops (pictures), and told what to edit either in
/// its address (its first open) or by a LoadItem push (every open after, the window being reused).
/// </summary>
public class ItemEditorWindowTests
{
    private static readonly Color Navy = Color.FromArgb(15, 23, 42);

    [Fact]
    public void ItIsACentredBorderlessWindowAroundOneBrowser()
    {
        using var form = new f_AddEditItem();

        Assert.Equal("Edit Item", form.Text);
        Assert.Equal("f_AddEditItem", form.Name);
        Assert.Equal(FormBorderStyle.None, form.FormBorderStyle);
        Assert.Equal(FormStartPosition.CenterScreen, form.StartPosition);
        Assert.Equal(new Size(940, 1000), form.ClientSize);
        var browser = Assert.Single(form.Controls.OfType<WebView2>());
        Assert.Equal(DockStyle.Fill, browser.Dock);
        Assert.True(browser.AllowExternalDrop);
        Assert.Equal(Navy, browser.DefaultBackgroundColor);
        Assert.Equal(Navy, form.BackColor);
    }

    [Fact]
    public void AnItemIsOpenedByItsIdAndANewOneByItsTypeAndPlace()
    {
        using var form = new f_AddEditItem { TimelineId = 5 };
        Assert.Equal("?timelineId=5&typeId=1", form.Query);
        form.DefaultTypeId = 2;
        form.DefaultYear = 1203.25;
        Assert.Equal("?timelineId=5&typeId=2&year=1203.25", form.Query);
        form.DefaultGranularity = 4;
        Assert.Equal("?timelineId=5&typeId=2&year=1203.25&granularity=4", form.Query);
        // An existing item needs nothing but its id; the defaults are for new ones.
        form.ItemId = "i 1&x";
        Assert.Equal("?timelineId=5&itemId=i%201%26x", form.Query);
        form.ItemId = "";
        Assert.Equal("?timelineId=5&typeId=2&year=1203.25&granularity=4", form.Query);
    }

    [Fact]
    public void AYearIsWrittenTheSameWhateverTheMachinesCulture()
    {
        var was = Thread.CurrentThread.CurrentCulture;
        Thread.CurrentThread.CurrentCulture = new System.Globalization.CultureInfo("hu-HU");
        try
        {
            using var form = new f_AddEditItem { TimelineId = 5, DefaultYear = -12.5 };
            Assert.Equal("?timelineId=5&typeId=1&year=-12.5", form.Query);
        }
        finally { Thread.CurrentThread.CurrentCulture = was; }
    }

    [Fact]
    public void ReopeningSetsWhatToEditAndThePushCarriesIt()
    {
        using var form = new f_AddEditItem();
        // No page yet: nothing to push to, so the next Load's address carries it. No throw.
        form.ReopenWithParams(7, null, 3, 99.5, 2);
        Assert.Equal("?timelineId=7&typeId=3&year=99.5&granularity=2", form.Query);
        Assert.Equal("""{"action":"LoadItem","payload":{"timelineId":7,"itemId":null,"typeId":3,"year":99.5,"granularity":2}}""", form.LoadItemMessage);
        form.ReopenWithParams(7, "i1", 1, null, null);
        Assert.Equal("""{"action":"LoadItem","payload":{"timelineId":7,"itemId":"i1","typeId":1,"year":null,"granularity":null}}""", form.LoadItemMessage);
    }
}
