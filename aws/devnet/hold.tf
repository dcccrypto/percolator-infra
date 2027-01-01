# On 31 Dec 2026 ecs.py moved the robots, the helper and the order servers without tofu: the account's EC2 calls failed, and no plan could run.
# tofu's state is from before that. Until somebody has read a plan against what runs, every plan and every apply is refused, whatever the settings
# say. Whoever reads the plan gives the word by hand: -var plan_read=ecs-1231 (RUNBOOK-ecs.md, "When EC2 answers again").
# It does not stop `tofu destroy`. prevent_destroy on the seats' disks and the database bucket refuses a destroy plan that includes them.
# After that apply: held = "" by a pull request, and the runs refused_* of the hold out of tests/stack.tftest.hcl. ecs.py changes something again: a new word here.
locals { held = "ecs-1231" }

variable "plan_read" {
  type        = string
  default     = ""
  nullable    = false
  description = "never in a file: given by hand, by whoever reads the plan"
}
