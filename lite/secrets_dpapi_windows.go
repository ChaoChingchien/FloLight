//go:build windows

package main

import (
	"fmt"
	"syscall"
	"unsafe"
)

// Windows DPAPI (CryptProtectData / CryptUnprotectData) via crypt32.dll.
// Secrets are encrypted with the current Windows user's credentials, so copying
// secrets.json to another machine or account cannot decrypt it.

var (
	crypt32DLL              = syscall.NewLazyDLL("crypt32.dll")
	procCryptProtectData    = crypt32DLL.NewProc("CryptProtectData")
	procCryptUnprotectData  = crypt32DLL.NewProc("CryptUnprotectData")
	kernel32DLL             = syscall.NewLazyDLL("kernel32.dll")
	procLocalFree           = kernel32DLL.NewProc("LocalFree")
)

type dataBlob struct {
	cbData uint32
	pbData *byte
}

const cryptProtectUIForbidden = 0x1

func dpapiAvailable() bool {
	return procCryptProtectData.Find() == nil && procCryptUnprotectData.Find() == nil && procLocalFree.Find() == nil
}

func dpapiProtect(plain []byte) ([]byte, error) {
	if len(plain) == 0 {
		return []byte{}, nil
	}
	in := dataBlob{cbData: uint32(len(plain)), pbData: &plain[0]}
	var out dataBlob
	desc, _ := syscall.UTF16PtrFromString("FloLight secrets")
	ok, _, err := procCryptProtectData.Call(
		uintptr(unsafe.Pointer(&in)),
		uintptr(unsafe.Pointer(desc)),
		0, 0, 0,
		cryptProtectUIForbidden,
		uintptr(unsafe.Pointer(&out)),
	)
	if ok == 0 {
		return nil, fmt.Errorf("CryptProtectData 失败：%v", err)
	}
	defer procLocalFree.Call(uintptr(unsafe.Pointer(out.pbData)))
	buf := make([]byte, out.cbData)
	copy(buf, unsafe.Slice(out.pbData, int(out.cbData)))
	return buf, nil
}

func dpapiUnprotect(enc []byte) ([]byte, error) {
	if len(enc) == 0 {
		return []byte{}, nil
	}
	in := dataBlob{cbData: uint32(len(enc)), pbData: &enc[0]}
	var out dataBlob
	var descPtr uintptr
	ok, _, err := procCryptUnprotectData.Call(
		uintptr(unsafe.Pointer(&in)),
		uintptr(unsafe.Pointer(&descPtr)),
		0, 0, 0,
		cryptProtectUIForbidden,
		uintptr(unsafe.Pointer(&out)),
	)
	if ok == 0 {
		return nil, fmt.Errorf("CryptUnprotectData 失败：%v", err)
	}
	defer procLocalFree.Call(uintptr(unsafe.Pointer(out.pbData)))
	buf := make([]byte, out.cbData)
	copy(buf, unsafe.Slice(out.pbData, int(out.cbData)))
	return buf, nil
}
