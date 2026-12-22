// Per-user login services. No administrator access and no shell interpolation of paths.
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const unit = (s) => '"' + s.replace(/%/g, '%%').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"';
export function servicePlan({ platform, root, home, node, uid }) {
  const id = 'demoshop-' + createHash('sha256').update(root).digest('hex').slice(0, 12);
  const args = [node, join(root, 'scripts', 'background-runner.mjs')];
  const logs = join(root, '.data');
  if (platform === 'darwin') {
    const label = `local.${id}`;
    const path = join(home, 'Library', 'LaunchAgents', `${label}.plist`);
    return { id, path, content: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>${args.map(a => `<string>${xml(a)}</string>`).join('')}</array>
<key>WorkingDirectory</key><string>${xml(root)}</string>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>15</integer>
<key>StandardOutPath</key><string>${xml(join(logs, 'background.log'))}</string>
<key>StandardErrorPath</key><string>${xml(join(logs, 'background-error.log'))}</string>
</dict></plist>`, stop: ['launchctl', ['bootout', `gui/${uid}/${label}`]], start: ['launchctl', ['bootstrap', `gui/${uid}`, path]] };
  }
  if (platform === 'linux') {
    const name = `${id}.service`;
    const path = join(home, '.config', 'systemd', 'user', name);
    return { id, path, content: `[Unit]\nDescription=DemoShop local quote tool\nAfter=network.target\n\n[Service]\nType=simple\nWorkingDirectory=${unit(root)}\nExecStart=${args.map(unit).join(' ')}\nRestart=always\nRestartSec=15\n\n[Install]\nWantedBy=default.target\n`, stop: ['systemctl', ['--user', 'disable', '--now', name]], start: ['systemctl', ['--user', 'enable', '--now', name]], reload: ['systemctl', ['--user', 'daemon-reload']] };
  }
  if (platform === 'win32') {
    // The per-user Startup folder launches silently at login; the runner supervises Node.
    const quote = s => '"' + s.replace(/"/g, '""') + '"';
    const command = args.map(a => '"' + a + '"').join(' ');
    return { id, path: join(home, 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', `${id}.vbs`), content: `Set shell = CreateObject("WScript.Shell")\r\nshell.Run ${quote(command)}, 0, False\r\n`, start: ['wscript.exe', []] };
  }
  return null;
}
