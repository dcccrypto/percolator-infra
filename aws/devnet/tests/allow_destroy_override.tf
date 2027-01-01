# NOT part of the stack: nothing loads a .tf file from this folder. scripts/tofu-test.sh and scripts/mutants.py copy it one folder up, into a temp
# copy: `tofu test` deletes what its runs made, which the two prevent_destroy lines refuse. scripts/destroy-refused.sh tests those lines themselves.
resource "aws_efs_file_system" "seat" {
  lifecycle { prevent_destroy = false }
}
resource "aws_s3_bucket" "indexer" {
  lifecycle { prevent_destroy = false }
}
