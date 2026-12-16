// The app waits for the market's settings (business.tsx), so if they can't be loaded, say so instead of staying blank
import('./start.tsx').catch(e => {
  console.error(e);
  document.getElementById('root')!.innerHTML = '<p style="font: 16px system-ui; padding: 40px">The Contest Configurator can\'t reach its server. Wait a minute, then reload the page.</p>';
});
