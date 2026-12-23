# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

## Labels applied by publishing skills

| Skill        | Published artifact             | Label in our tracker |
| ------------ | ------------------------------ | -------------------- |
| `to-spec`    | Published specification        | `ready-for-agent`    |
| `to-tickets` | Prepared implementation ticket | `ready-for-agent`    |

The automatic Issue triage workflow uses the combined, deduplicated `TRIAGE_SKIP_LABELS` list: `ready-for-agent`. It skips an Issue with any label from this list before installing Kimi Code CLI or calling the model, so published specifications and prepared tickets are not triaged again.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.
