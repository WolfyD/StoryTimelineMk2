using System;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace StoryTimelineMk2.Forms
{
    /// <summary>
    /// R-H2: one window built and warmed before anyone asks for it, so it opens at once. <see cref="Begin"/>
    /// warms one unless one is warm or warming; <see cref="Take"/> hands it out. Warming the next one is
    /// left to the caller, after the window it took is shown, so the timing that first opens depend on
    /// stays where it was.
    /// </summary>
    internal sealed class Prewarmer<T>(Func<T> create, Func<T, Task> warm) where T : Form
    {
        private T? _warm;
        private bool _warming;

        /// <summary>Warms one in the background; the task is only for tests to wait on.</summary>
        public Task Begin()
        {
            if (_warm != null || _warming) return Task.CompletedTask;
            _warming = true;
            return WarmAsync();
        }

        private async Task WarmAsync()
        {
            T? form = null;
            try
            {
                form = create();
                await warm(form);
                _warm = form;
            }
            catch (Exception ex)
            {
                // Nobody is waiting on it: the window is built cold when asked for, and shows its own error then.
                Logger.Error($"{typeof(T).Name}.Prewarm", ex);
                form?.Dispose();
            }
            finally
            {
                _warming = false;
            }
        }

        /// <summary>The warm one, or null when there is none or it was closed meanwhile.</summary>
        public T? Take()
        {
            var form = _warm;
            _warm = null;
            return form is { IsDisposed: true } ? null : form;
        }
    }
}
