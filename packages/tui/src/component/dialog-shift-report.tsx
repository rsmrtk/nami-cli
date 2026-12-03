import { createMemo, onMount } from "solid-js"
import { useDialog } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"
import { DialogAlert } from "../ui/dialog-alert"
import type { ReportRow } from "../util/shift"

// The report when a shift ends: one short row per alert, the ones that need you first. Enter on a row opens the whole text. No search: it is
// a list to read, not to filter. The headline is the first row.
export function DialogShiftReport(props: { rows: ReportRow[]; text: string }) {
  const dialog = useDialog()
  onMount(() => dialog.setSize("large"))
  const options = createMemo(() =>
    props.rows.length
      ? props.rows.map((r, i) => ({ value: String(i), title: r.title, description: r.line, category: i === 0 ? props.text.split("\n")[0] : undefined }))
      : [{ value: "quiet", title: "A quiet shift", description: "No alert needed an investigation.", category: "Shift report" }],
  )
  return (
    <DialogSelect
      title="Shift report"
      renderFilter={false}
      options={options()}
      onSelect={(option) => {
        const row = props.rows[Number(option.value)]
        if (!row) return dialog.clear()
        dialog.replace(() => <DialogAlert title={row.title} message={row.detail} onConfirm={() => dialog.replace(() => <DialogShiftReport rows={props.rows} text={props.text} />)} />)
      }}
    />
  )
}
