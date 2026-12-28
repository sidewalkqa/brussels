import { html } from "../../shared/html.js";

function familyLabel(id, t) {
  if (id === "local") return t("edit.types.local");
  return t("edit.types.tertiary");
}

export function roadTypesView({ families, chosen }, { t }) {
  return html`
    <fieldset class="edit-types">
      <legend>${t("edit.types.title")}</legend>
      ${families.map(({ id, highways }) => {
        const checked = chosen.includes(id);
        const only = checked && chosen.length === 1;
        return html`<label class="edit-check" title="${highways.join(", ")}"><input type="checkbox" name="edit-type" value="${id}"${checked ? html` checked` : ""}${only ? html` disabled` : ""}> ${familyLabel(id, t)}</label>`;
      })}
    </fieldset>
  `;
}
