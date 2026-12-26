import { i18n } from "../../map/i18n.js";
import { store } from "../../map/store.js";
import { MAX_TAG_LENGTH, buildChangesetTags, hashtagsValue, normalizeHashtags, sourceValue, splitList, tooLongFields } from "../changeset.js";
import { composeComment, describeGroup, indexCommunes } from "../places.js";
import { tooLongMessage } from "../views/queue.js";

const COMMENT_FIELDS = new Set(["cs-remark", "cs-hashtags", "cs-hashtags-on"]);

export function createChangesetForm(ctx) {
  const { state } = ctx;
  const { form } = state;
  const queueEl = ctx.el.queue;
  let communes = [];

  fetch(new URL("../../communes.geojson", import.meta.url))
    .then(res => (res.ok ? res.json() : null))
    .then((data) => {
      communes = indexCommunes(data);
      if (state.plan) ctx.renderQueue();
    })
    .catch(() => {});

  const sources = () => [...form.sources, ...splitList(form.sourceOther)];
  const hashtags = () => form.useHashtags ? normalizeHashtags(form.hashtags.split(/[\s;,]+/).filter(Boolean)) : [];
  const commentFor = group => composeComment(describeGroup(group.entries, communes), { remark: form.remark, hashtags: hashtags() });
  const comments = () => state.plan ? state.plan.groups.map(commentFor) : [];
  const issues = () => tooLongFields({ source: sourceValue(sources()), hashtags: hashtagsValue(hashtags()) });

  function tags(group, changesetsCount) {
    return buildChangesetTags({
      comment: commentFor(group),
      sources: sources(),
      hashtags: hashtags(),
      reviewRequested: form.review,
      locale: i18n.lang,
      host: `${window.location.origin}${window.location.pathname}`,
      imageryUsed: [...(store.imageryUsed || [])],
      changesetsCount,
    });
  }

  function tagsError(err) {
    if (err.message === "source-required") return i18n.t("edit.upload.sourceRequired");
    const tooLong = /^tag-too-long:(.+)$/.exec(err.message || "");
    if (tooLong) return tooLong[1].split(",").map(key => tooLongMessage({ key, max: MAX_TAG_LENGTH }, i18n.t)).join(" ");
    return null;
  }

  function showHashtagsField() {
    queueEl.querySelector("[data-hashtags-field]")?.classList.toggle("is-disabled", !form.useHashtags);
    const input = queueEl.querySelector('input[name="cs-hashtags"]');
    if (input) input.disabled = !form.useHashtags;
  }

  function showComments() {
    comments().forEach((text, i) => {
      const el = queueEl.querySelector(`[data-comment-group="${i}"]`);
      if (el) el.textContent = text;
    });
  }

  function showIssues() {
    const found = issues();
    for (const key of ["source", "hashtags"]) {
      const el = queueEl.querySelector(`[data-field-error="${key}"]`);
      const issue = found.find(i => i.key === key);
      if (el) el.textContent = issue ? tooLongMessage(issue, i18n.t) : "";
    }
    const send = queueEl.querySelector('[data-edit-action="send"]');
    if (send) send.disabled = found.length > 0 || !state.user || !ctx.writeAllowed() || state.busy;
  }

  const fields = {
    "cs-remark": (el) => { form.remark = el.value; },
    "cs-source-other": (el) => { form.sourceOther = el.value; },
    "cs-hashtags": (el) => { form.hashtags = el.value; },
    "cs-hashtags-on": (el) => {
      form.useHashtags = el.checked;
      showHashtagsField();
    },
    "cs-review": (el) => { form.review = el.checked; },
    "cs-source": (el) => {
      form.sources = el.checked ? [...new Set([...form.sources, el.value])] : form.sources.filter(v => v !== el.value);
    },
  };

  queueEl.addEventListener("input", ({ target }) => {
    if (ctx.isUploading()) return;
    fields[target.name]?.(target);
    if (COMMENT_FIELDS.has(target.name)) showComments();
    showIssues();
  });

  return { comments, issues, tags, tagsError };
}
