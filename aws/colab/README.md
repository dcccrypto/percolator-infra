# The bucket for `colab-job`

Private S3 bucket in London for jobs the Mac mini runs on Google Colab. Colab machines get no AWS key: the Mac signs
addresses for the job's own objects (6 hours, renewed while it runs) and hands over only those.
`raw/` (inputs, saved progress) expires after 60 days; `results/` is kept. Expected cost: 1 to 2 USD a month, alarm at 3.

## Switch on (operator, once, on the Mac, signed in as an account admin)

```
A=<account id>
printf 'account_id = "%s"\nalert_email = "<address>"\n' $A > aws/colab/local.auto.tfvars   # not committed
tofu -chdir=aws/colab init -backend-config="bucket=percolator-devnet-tofu-$A"              # 1
tofu -chdir=aws/colab apply                                                                # 2
aws ce update-cost-allocation-tags-status --cost-allocation-tags-status TagKey=Project,Status=Active   # 3
aws/scripts/colab-setup-mac.sh $A                                                          # 4
```

Step 3 makes the alarm see the cost (up to a day later). If it is refused because AWS has not seen the tag yet, run it
again the next day, or tick `Project` under Billing, Cost allocation tags.
Step 4 makes the Mac user's access key, puts it in the login keychain (never in a file or on screen) and writes
`~/.config/colab-job/config.json`. From then on new jobs use the bucket.

## Way back

`aws iam delete-access-key` for `percolator-colab-mac`, `security delete-generic-password -s colab-job-s3`, remove
`~/.config/colab-job/config.json`. New jobs then move files over the Colab connection again. The bucket has
`prevent_destroy`: empty it and remove that line by hand if it really must go.
