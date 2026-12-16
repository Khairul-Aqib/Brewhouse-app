using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

// Runs one command inside a Windows Job Object.
// Ends the whole job when the command exits, a stop file appears, or the app process ends.
// It then reports whether the job is empty. The helper itself stays outside the job.
static class JobRun
{
    [StructLayout(LayoutKind.Sequential)]
    struct BASIC_LIMIT { public long PerProcessUserTimeLimit; public long PerJobUserTimeLimit; public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize; public UIntPtr MaximumWorkingSetSize; public uint ActiveProcessLimit;
        public UIntPtr Affinity; public uint PriorityClass; public uint SchedulingClass; }
    [StructLayout(LayoutKind.Sequential)]
    struct IO_COUNTERS { public ulong a, b, c, d, e, f; }
    [StructLayout(LayoutKind.Sequential)]
    struct EXTENDED_LIMIT { public BASIC_LIMIT Basic; public IO_COUNTERS Io; public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit; public UIntPtr PeakProcessMemoryUsed; public UIntPtr PeakJobMemoryUsed; }
    [StructLayout(LayoutKind.Sequential)]
    struct ACCOUNTING { public long a, b, c, d; public uint PageFaults, TotalProcesses, ActiveProcesses, TerminatedProcesses; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO { public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref EXTENDED_LIMIT info, int length);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool QueryInformationJobObject(IntPtr job, int infoClass, out ACCOUNTING info, int length, IntPtr returned);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcess(string app, string commandLine, IntPtr pa, IntPtr ta, bool inherit, uint flags,
        IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll", SetLastError = true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateProcess(IntPtr process, uint code);
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out uint code);

    static int Fail(string step)
    {
        Console.Error.WriteLine("jobrun: " + step + " failed: " + new Win32Exception(Marshal.GetLastWin32Error()).Message);
        return 97;
    }

    static string Take(string name)
    {
        string value = Environment.GetEnvironmentVariable(name);
        Environment.SetEnvironmentVariable(name, null);
        return value;
    }

    static int Main()
    {
        string command = Take("RD_COMMAND");
        string stopFile = Take("RD_STOP_FILE");
        string resultFile = Take("RD_RESULT_FILE");
        string parentId = Take("RD_PARENT_PID");
        if (String.IsNullOrEmpty(command) || String.IsNullOrEmpty(stopFile) || String.IsNullOrEmpty(resultFile) || String.IsNullOrEmpty(parentId))
        { Console.Error.WriteLine("jobrun: missing settings"); return 98; }

        Process parent;
        try { parent = Process.GetProcessById(Int32.Parse(parentId)); if (parent.HasExited) return 96; }
        catch (Exception) { Console.Error.WriteLine("jobrun: app process not found"); return 96; }

        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero) return Fail("CreateJobObject");
        EXTENDED_LIMIT limit = new EXTENDED_LIMIT();
        limit.Basic.LimitFlags = 0x2000; // KILL_ON_JOB_CLOSE, no breakaway flags
        if (!SetInformationJobObject(job, 9, ref limit, Marshal.SizeOf(typeof(EXTENDED_LIMIT)))) return Fail("SetInformationJobObject");

        STARTUPINFO si = new STARTUPINFO();
        si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
        si.dwFlags = 0x100;
        si.hStdInput = GetStdHandle(-10);
        si.hStdOutput = GetStdHandle(-11);
        si.hStdError = GetStdHandle(-12);
        PROCESS_INFORMATION pi;
        string shell = Environment.GetEnvironmentVariable("ComSpec");
        if (!CreateProcess(shell, "cmd.exe /d /s /c \"" + command + "\"", IntPtr.Zero, IntPtr.Zero, true,
            0x4, IntPtr.Zero, null, ref si, out pi)) return Fail("CreateProcess");
        if (!AssignProcessToJobObject(job, pi.hProcess))
        {
            int result = Fail("AssignProcessToJobObject");
            TerminateProcess(pi.hProcess, 97);
            return result;
        }
        if (ResumeThread(pi.hThread) == 0xFFFFFFFF)
        {
            int result = Fail("ResumeThread");
            TerminateProcess(pi.hProcess, 97);
            return result;
        }

        bool stopped = false;
        while (WaitForSingleObject(pi.hProcess, 200) != 0)
        {
            if (File.Exists(stopFile) || parent.HasExited) { stopped = true; break; }
        }
        uint code = 1;
        if (!stopped) GetExitCodeProcess(pi.hProcess, out code);

        // End anything still in the job, then check that nothing is left in it.
        TerminateJobObject(job, 1);
        bool empty = false;
        for (int i = 0; i < 50 && !empty; i++)
        {
            ACCOUNTING info;
            if (QueryInformationJobObject(job, 1, out info, Marshal.SizeOf(typeof(ACCOUNTING)), IntPtr.Zero) && info.ActiveProcesses == 0) empty = true;
            else System.Threading.Thread.Sleep(100);
        }
        try { File.WriteAllText(resultFile, empty ? "empty" : "not-empty"); }
        catch (Exception e) { Console.Error.WriteLine("jobrun: could not write result: " + e.Message); }
        return unchecked((int)code);
    }
}
