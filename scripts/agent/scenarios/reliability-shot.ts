import { arg } from "../args";
import { check, report } from "../checks";
import { captureWindow } from "../screenshot";
import { session } from "../session";

const started = Date.now();
const out = arg("out", "/tmp/opencode/reliability-final.png")!;
const api = await session();

const shot = await captureWindow(api.cdp, out, 1);
check("final screenshot captured", shot.bytes > 0, `${out} (${shot.bytes} bytes)`);

process.exitCode = report("reliability.shot", Date.now() - started);
