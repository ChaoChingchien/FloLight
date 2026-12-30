//go:build !liteqa

package main

import "context"

// qaOnDomReady 在正式构建中为空实现，不注入任何测试代码。
func qaOnDomReady(a *Backend, ctx context.Context) {}
