using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class BayhanAudioDevices {
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class Enumerator {}

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IEnumerator {
        void EnumAudioEndpoints(int flow, int state, out IDevices devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
    }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDevices {
        void GetCount(out uint count);
        void Item(uint index, out IDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDevice {
        void Activate(ref Guid id, int context, IntPtr parameters, out IntPtr result);
        void OpenPropertyStore(int mode, out IProperties store);
        void GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    }

    [StructLayout(LayoutKind.Sequential)]
    struct PropertyKey {
        public Guid Format;
        public uint Id;
    }

    [StructLayout(LayoutKind.Explicit, Size = 24)]
    struct PropertyValue {
        [FieldOffset(0)] public ushort Type;
        [FieldOffset(8)] public IntPtr Pointer;
    }

    [DllImport("ole32.dll")]
    static extern int PropVariantClear(ref PropertyValue value);

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IProperties {
        void GetCount(out uint count);
        void GetAt(uint index, out PropertyKey key);
        void GetValue(ref PropertyKey key, out PropertyValue value);
    }

    // Windows policy API used by the sound control panel. Reserved methods preserve vtable offsets.
    [ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")]
    class PolicyClient {}

    [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPolicy {
        void GetMixFormat();
        void GetDeviceFormat();
        void ResetDeviceFormat();
        void SetDeviceFormat();
        void GetProcessingPeriod();
        void SetProcessingPeriod();
        void GetShareMode();
        void SetShareMode();
        void GetPropertyValue();
        void SetPropertyValue();
        void SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
    }

    public sealed class Endpoint {
        public string id { get; set; }
        public string title { get; set; }
        public int flow { get; set; }
        public bool selected { get; set; }
    }

    static string FriendlyName(IDevice device) {
        IProperties store;
        device.OpenPropertyStore(0, out store);
        var key = new PropertyKey { Format = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), Id = 14 };
        PropertyValue value;
        store.GetValue(ref key, out value);
        try { return value.Type == 31 ? Marshal.PtrToStringUni(value.Pointer) : null; }
        finally { PropVariantClear(ref value); }
    }

    public static Endpoint[] List() {
        var enumerator = (IEnumerator)new Enumerator();
        var outputs = new List<Endpoint>();
        for (int flow = 0; flow <= 1; flow++) {
            string currentId = null;
            IDevice current;
            if (enumerator.GetDefaultAudioEndpoint(flow, 1, out current) == 0) current.GetId(out currentId);
            IDevices devices;
            enumerator.EnumAudioEndpoints(flow, 1, out devices);
            uint count;
            devices.GetCount(out count);
            for (uint index = 0; index < count; index++) {
                IDevice device;
                devices.Item(index, out device);
                string id;
                device.GetId(out id);
                string title = FriendlyName(device);
                outputs.Add(new Endpoint { id = id, title = title ?? id, flow = flow, selected = id == currentId });
            }
        }
        return outputs.ToArray();
    }

    public static bool Select(string id) {
        if (!Array.Exists(List(), device => device.id == id)) return false;
        var policy = (IPolicy)new PolicyClient();
        policy.SetDefaultEndpoint(id, 0);
        policy.SetDefaultEndpoint(id, 1);
        return true;
    }
}
