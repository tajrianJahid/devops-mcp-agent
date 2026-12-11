# EC2 instance with high CPU

Use this when a CloudWatch alarm reports sustained high CPU on an EC2 instance.

## Confirm the instance and its state

List running instances in the region and find the instance by its Name tag or instance ID. Check its instance type and launch time.

## Check whether it is a burstable instance

T-family instances (t3, t4g) run out of CPU credits under sustained load. Check the CPUCreditBalance metric. If it is near zero, switch to unlimited mode or a larger, non-burstable type.

## Find the busy process

Connect with SSM Session Manager and run `top` or `ps aux --sort=-%cpu | head` to find the process using the CPU.

## Scale or fix

If load is expected, scale out the Auto Scaling group or move to a larger instance type. If it is a runaway process, restart the service and open a ticket for the root cause.
