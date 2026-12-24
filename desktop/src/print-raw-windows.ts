import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const RAW_PRINTER_HELPER_CS = `
using System;
using System.Runtime.InteropServices;

public class RawPrinterHelper {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }

  [DllImport("winspool.drv", EntryPoint = "OpenPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.drv", EntryPoint = "ClosePrinter", SetLastError = true, ExactSpelling = true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In] DOCINFOA di);
  [DllImport("winspool.drv", EntryPoint = "EndDocPrinter", SetLastError = true, ExactSpelling = true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", EntryPoint = "StartPagePrinter", SetLastError = true, ExactSpelling = true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", EntryPoint = "EndPagePrinter", SetLastError = true, ExactSpelling = true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", EntryPoint = "WritePrinter", SetLastError = true, ExactSpelling = true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);

  public static bool SendBytesToPrinter(string printerName, byte[] bytes) {
    IntPtr hPrinter;
    DOCINFOA di = new DOCINFOA();
    di.pDocName = "Dawlance IMS Receipt";
    di.pDataType = "RAW";
    int written = 0;

    if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) return false;
    try {
      if (!StartDocPrinter(hPrinter, 1, di)) return false;
      try {
        if (!StartPagePrinter(hPrinter)) return false;
        try {
          IntPtr pBytes = Marshal.AllocHGlobal(bytes.Length);
          try {
            Marshal.Copy(bytes, 0, pBytes, bytes.Length);
            return WritePrinter(hPrinter, pBytes, bytes.Length, out written) && written == bytes.Length;
          } finally {
            Marshal.FreeHGlobal(pBytes);
          }
        } finally {
          EndPagePrinter(hPrinter);
        }
      } finally {
        EndDocPrinter(hPrinter);
      }
    } finally {
      ClosePrinter(hPrinter);
    }
  }
}
`;

export function printRawBuffer(buffer: Buffer, printerName: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!printerName) {
      reject(new Error('No ESC/POS printer selected.'));
      return;
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dawlance-escpos-'));
    const dataPath = path.join(tmpDir, 'receipt.bin');
    const cleanup = () => {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* best effort */ }
    };

    try {
      fs.writeFileSync(dataPath, buffer);
    } catch (err) {
      cleanup();
      reject(err);
      return;
    }

    const printerNameB64 = Buffer.from(printerName, 'utf16le').toString('base64');
    const script = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
${RAW_PRINTER_HELPER_CS}
'@
$printerName = [System.Text.Encoding]::Unicode.GetString([System.Convert]::FromBase64String('${printerNameB64}'))
$bytes = [System.IO.File]::ReadAllBytes('${dataPath.replace(/\\/g, '\\\\')}')
$ok = [RawPrinterHelper]::SendBytesToPrinter($printerName, $bytes)
if (-not $ok) { throw "WritePrinter failed for '$printerName'" }
`;

    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script]);
    let stderr = '';
    ps.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    ps.on('error', (err) => { cleanup(); reject(err); });
    ps.on('close', (code) => {
      cleanup();
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `powershell exited with code ${code}`));
    });
  });
}
