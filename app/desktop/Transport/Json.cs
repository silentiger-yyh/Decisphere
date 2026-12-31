using System;
using System.Collections;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Globalization;
using System.Linq;
using System.Web.Script.Serialization;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal static class Json
    {
        private static JavaScriptSerializer Serializer()
        {
            return new JavaScriptSerializer { MaxJsonLength = 640 * 1024 * 1024, RecursionLimit = 80 };
        }

        public static string Encode(object value)
        {
            return Serializer().Serialize(value);
        }
        public static J Parse(string text)
        {
            return Serializer().Deserialize<J>(text);
        }

        public static object Get(this J d, string name)
        {
            object v;
            return d != null && d.TryGetValue(name, out v) ? v : null;
        }
        public static J Obj(this J d, string name)
        {
            return d.Get(name) as J ?? new J();
        }
        public static string S(this J d, string name)
        {
            return Convert.ToString(d.Get(name), CultureInfo.InvariantCulture) ?? "";
        }
        public static int N(this J d, string name)
        {
            return Convert.ToInt32(d.Get(name), CultureInfo.InvariantCulture);
        }
        public static double D(this J d, string name)
        {
            return Convert.ToDouble(d.Get(name), CultureInfo.InvariantCulture);
        }
        public static bool B(this J d, string name)
        {
            return d.Get(name) is bool && (bool)d.Get(name);
        }
        public static IEnumerable<J> Rows(this J d, string name)
        {
            return (d.Get(name) as IEnumerable ?? new object[0]).OfType<J>();
        }
        public static IEnumerable<string> Strings(this J d, string name)
        {
            return (d.Get(name) as IEnumerable ?? new object[0]).OfType<string>();
        }
    }

    internal class NoticeException : Exception
    {
        public NoticeException(string message) : base(message) {}
    }
}
