import { SingleEmployeeWorkbench } from "../../components/single-employee-workbench";
import { getProviderRegistryStatus } from "../../lib/runtime/providers";
import { createInitialState } from "../../lib/runtime/store";

export default function EmployeeWorkbenchPage() {
  const initialState = createInitialState();
  const initialProviders = getProviderRegistryStatus().providers.map(
    ({ id, label, role, configured, eligible, tier, connection }) => ({
      id,
      label,
      role,
      configured,
      eligible,
      tier,
      connection,
    }),
  );

  return (
    <main className="content" style={{ maxWidth: 1220, margin: "0 auto", padding: "24px 18px" }}>
      <header className="topbar">
        <div>
          <span className="eyebrow">E‑VORA AI / SINGLE EMPLOYEE WORKBENCH</span>
          <h1>غرفة تشغيل الموظف الواحد والذاكرة</h1>
          <p>
            تشغيل فعلي لموظف الجودة والمراقبة عبر الموجه الرئيسي والنماذج المجانية فقط — بدون Claude أو خدمات مدفوعة
          </p>
        </div>
        <form action="/" method="get">
          <button type="submit" className="ops-btn">
            العودة لمركز القيادة
          </button>
        </form>
      </header>

      <SingleEmployeeWorkbench
        initialState={initialState}
        initialProviders={initialProviders}
      />
    </main>
  );
}
