import { html } from "../../shared/html.js";

export function roadTypesView({ highways, chosen }, { t }) {
  return html`
    <fieldset class="edit-types">
      <legend>${t("edit.types.title")}</legend>
      ${highways.map((highway) => {
        const checked = chosen.includes(highway);
        const only = checked && chosen.length === 1;
        return html`<label class="edit-check"><input type="checkbox" name="edit-type" value="${highway}"${checked ? html` checked` : ""}${only ? html` disabled` : ""}> ${highway}</label>`;
      })}
    </fieldset>
  `;
}
