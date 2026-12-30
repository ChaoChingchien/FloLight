package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const syncFileName = "floatdo-sync.json"

type appErr struct{ msg string }

func (e *appErr) Error() string { return e.msg }

func httpClient(timeout time.Duration, insecure bool) *http.Client {
	tr := &http.Transport{}
	if insecure {
		tr.TLSClientConfig = &tls.Config{InsecureSkipVerify: true}
	}
	return &http.Client{Timeout: timeout, Transport: tr}
}

// ---------- folder ----------

func folderPull(dir, fileName string) (M, error) {
	dir = strings.TrimSpace(dir)
	if dir == "" {
		return nil, &appErr{"请先填写同步文件夹路径"}
	}
	if fileName == "" {
		fileName = syncFileName
	}
	raw, err := os.ReadFile(filepath.Join(dir, fileName))
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, &appErr{"读取同步文件夹失败：" + err.Error()}
	}
	if strings.TrimSpace(string(raw)) == "" {
		return nil, nil
	}
	var m M
	if json.Unmarshal(raw, &m) != nil {
		return nil, &appErr{"同步文件不是有效的 JSON，可能已损坏"}
	}
	if fileName != syncFileName {
		return m, nil // raw snapshot (team file)
	}
	snap := normalizeSnapshot(m)
	if snap == nil {
		return nil, &appErr{"同步文件格式不正确"}
	}
	return snap, nil
}

func folderPush(dir, fileName string, snap M) error {
	dir = strings.TrimSpace(dir)
	if dir == "" {
		return &appErr{"请先填写同步文件夹路径"}
	}
	if fileName == "" {
		fileName = syncFileName
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return &appErr{"无法创建同步文件夹：" + err.Error()}
	}
	b, _ := json.Marshal(snap)
	tmp := filepath.Join(dir, fileName+".tmp")
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return &appErr{"写入同步文件失败：" + err.Error()}
	}
	return os.Rename(tmp, filepath.Join(dir, fileName))
}

// ---------- WebDAV ----------

func webdavRequest(method, target string, headers map[string]string, body []byte, user, pass string, insecure bool) (*http.Response, []byte, error) {
	req, err := http.NewRequest(method, target, bytes.NewReader(body))
	if err != nil {
		return nil, nil, &appErr{"WebDAV 地址不正确：" + err.Error()}
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	if user != "" || pass != "" {
		req.SetBasicAuth(user, pass)
	}
	res, err := httpClient(20*time.Second, insecure).Do(req)
	if err != nil {
		return nil, nil, &appErr{"无法连接 WebDAV 服务器：" + err.Error()}
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 16<<20))
	return res, data, nil
}

func encodeSegments(p string) string {
	parts := strings.Split(strings.Trim(p, "/"), "/")
	out := make([]string, 0, len(parts))
	for _, seg := range parts {
		if seg != "" {
			out = append(out, url.PathEscape(seg))
		}
	}
	return strings.Join(out, "/")
}

func webdavExplain(status int, what string) error {
	switch status {
	case 401:
		return &appErr{what + "失败：WebDAV 认证失败，请检查用户名或密码（群晖请使用 DSM 账号密码）"}
	case 403:
		return &appErr{what + "失败：没有权限访问该路径（HTTP 403），请检查账号对目标文件夹的读写权限"}
	case 404:
		return &appErr{what + "失败：路径不存在（HTTP 404），请检查远程路径"}
	case 409:
		return &appErr{what + "失败：上级目录不存在且无法创建（HTTP 409），请先在群晖上建好文件夹，或换一个远程路径"}
	case 507:
		return &appErr{what + "失败：服务器存储空间不足（HTTP 507）"}
	}
	return &appErr{fmt.Sprintf("%s失败：服务器返回 HTTP %d", what, status)}
}

func webdavPull(settings M) (M, error) {
	base := strings.TrimRight(strings.TrimSpace(str(settings["url"])), "/")
	if !strings.HasPrefix(base, "http://") && !strings.HasPrefix(base, "https://") {
		return nil, &appErr{"请填写 WebDAV 地址，例如 http://192.168.1.10:5005 或 https://nas.example.com:5006"}
	}
	remote := "/" + strings.TrimLeft(strings.TrimSpace(str(settings["remotePath"])), "/")
	if remote == "/" || remote == "" {
		remote = "/floatdo/floatdo-sync.json"
	}
	user, pass := str(settings["username"]), str(settings["password"])
	insecure := truthy(settings["allowSelfSigned"])
	res, data, err := webdavRequest("GET", base+"/"+encodeSegments(remote), nil, nil, user, pass, insecure)
	if err != nil {
		return nil, err
	}
	if res.StatusCode == 404 {
		return nil, nil
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, webdavExplain(res.StatusCode, "读取云端数据")
	}
	if strings.TrimSpace(string(data)) == "" {
		return nil, nil
	}
	var m M
	if json.Unmarshal(data, &m) != nil {
		ct := res.Header.Get("Content-Type")
		if !strings.Contains(strings.ToLower(ct), "json") && !strings.HasPrefix(strings.TrimSpace(string(data)), "{") {
			return nil, &appErr{fmt.Sprintf("读取云端数据返回的不是 JSON（HTTP %d），请检查地址是否指向 WebDAV 服务", res.StatusCode)}
		}
		return nil, &appErr{"云端同步文件不是有效的 JSON，可能已损坏"}
	}
	snap := normalizeSnapshot(m)
	if snap == nil {
		return nil, &appErr{"云端同步文件格式不正确"}
	}
	return snap, nil
}

func webdavPush(settings M, snap M) error {
	base := strings.TrimRight(strings.TrimSpace(str(settings["url"])), "/")
	remote := "/" + strings.TrimLeft(strings.TrimSpace(str(settings["remotePath"])), "/")
	if remote == "/" {
		remote = "/floatdo/floatdo-sync.json"
	}
	user, pass := str(settings["username"]), str(settings["password"])
	insecure := truthy(settings["allowSelfSigned"])
	// Make sure parent folders exist (MKCOL; 405 = already exists).
	parts := strings.Split(strings.Trim(remote, "/"), "/")
	for i := 1; i < len(parts); i++ {
		dir := "/" + strings.Join(parts[:i], "/")
		res, _, err := webdavRequest("MKCOL", base+"/"+encodeSegments(dir), nil, nil, user, pass, insecure)
		if err == nil && res.StatusCode != 200 && res.StatusCode != 201 && res.StatusCode != 204 && res.StatusCode != 301 && res.StatusCode != 302 && res.StatusCode != 405 {
			if res.StatusCode == 401 || res.StatusCode == 403 {
				return webdavExplain(res.StatusCode, "创建远程目录")
			}
		}
	}
	body, _ := json.Marshal(snap)
	res, _, err := webdavRequest("PUT", base+"/"+encodeSegments(remote), map[string]string{"Content-Type": "application/json; charset=utf-8"}, body, user, pass, insecure)
	if err != nil {
		return err
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return webdavExplain(res.StatusCode, "上传云端数据")
	}
	return nil
}

// ---------- S3 (SigV4, path-style or virtual-host) ----------

func hmacSHA256(key, data []byte) []byte {
	h := hmac.New(sha256.New, key)
	h.Write(data)
	return h.Sum(nil)
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func s3Settings(settings M) (endpoint, region, bucket, prefix, accessKey, secretKey string, pathStyle bool, err error) {
	endpoint = strings.TrimRight(strings.TrimSpace(str(settings["endpoint"])), "/")
	region = strings.TrimSpace(str(settings["region"]))
	if region == "" {
		region = "auto"
	}
	bucket = strings.TrimSpace(str(settings["bucket"]))
	prefix = strings.TrimLeft(strings.TrimSpace(str(settings["prefix"])), "/")
	if prefix != "" && !strings.HasSuffix(prefix, "/") {
		prefix += "/"
	}
	accessKey = strings.TrimSpace(str(settings["accessKeyId"]))
	secretKey = str(settings["secretKey"])
	pathStyle = settings["forcePathStyle"] == nil || truthy(settings["forcePathStyle"])
	if bucket == "" {
		err = &appErr{"请填写存储桶（Bucket）名称"}
		return
	}
	if accessKey == "" || secretKey == "" {
		err = &appErr{"请填写 Access Key ID 与 Secret Access Key"}
		return
	}
	if endpoint != "" && !strings.HasPrefix(endpoint, "http://") && !strings.HasPrefix(endpoint, "https://") {
		err = &appErr{"Endpoint 需以 https:// 或 http:// 开头，例如 https://<账号ID>.r2.cloudflarestorage.com"}
		return
	}
	if endpoint == "" {
		endpoint = "https://s3." + region + ".amazonaws.com"
	}
	return
}

func s3ObjectURL(settings M, key string) (string, string, string, bool, error) {
	endpoint, _, bucket, _, _, _, pathStyle, err := s3Settings(settings)
	if err != nil {
		return "", "", "", false, err
	}
	u, perr := url.Parse(endpoint)
	if perr != nil {
		return "", "", "", false, &appErr{"Endpoint 格式不正确"}
	}
	host := u.Host
	var path string
	if pathStyle {
		path = "/" + bucket + "/" + encodeSegments(key)
	} else {
		host = bucket + "." + u.Host
		path = "/" + encodeSegments(key)
	}
	return u.Scheme, host, path, true, nil
}

func awsEncode(s string) string {
	// RFC 3986 unreserved chars stay, everything else is percent-encoded.
	out := make([]string, 0)
	for _, b := range []byte(s) {
		if (b >= 'A' && b <= 'Z') || (b >= 'a' && b <= 'z') || (b >= '0' && b <= '9') || b == '-' || b == '_' || b == '.' || b == '~' {
			out = append(out, string(b))
		} else {
			out = append(out, fmt.Sprintf("%%%02X", b))
		}
	}
	return strings.Join(out, "")
}

func s3Do(settings M, method, key string, body []byte, contentType string) (int, []byte, error) {
	scheme, host, path, _, err := s3ObjectURL(settings, key)
	if err != nil {
		return 0, nil, err
	}
	_, region, _, _, accessKey, secretKey, _, _ := s3Settings(settings)
	now := time.Now().UTC()
	amzDate := now.Format("20060102T150405Z")
	dateStamp := now.Format("20060102")
	payloadHash := sha256Hex(body)
	canonicalURI := path
	canonicalHeaders := "host:" + host + "\n" + "x-amz-content-sha256:" + payloadHash + "\n" + "x-amz-date:" + amzDate + "\n"
	signedHeaders := "host;x-amz-content-sha256;x-amz-date"
	canonicalRequest := method + "\n" + canonicalURI + "\n\n" + canonicalHeaders + "\n" + signedHeaders + "\n" + payloadHash
	scope := dateStamp + "/" + region + "/s3/aws4_request"
	stringToSign := "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + sha256Hex([]byte(canonicalRequest))
	kDate := hmacSHA256([]byte("AWS4"+secretKey), []byte(dateStamp))
	kRegion := hmacSHA256(kDate, []byte(region))
	kService := hmacSHA256(kRegion, []byte("s3"))
	kSigning := hmacSHA256(kService, []byte("aws4_request"))
	signature := hex.EncodeToString(hmacSHA256(kSigning, []byte(stringToSign)))
	auth := "AWS4-HMAC-SHA256 Credential=" + accessKey + "/" + scope + ", SignedHeaders=" + signedHeaders + ", Signature=" + signature

	req, rerr := http.NewRequest(method, scheme+"://"+host+canonicalURI, bytes.NewReader(body))
	if rerr != nil {
		return 0, nil, &appErr{"S3 请求构造失败：" + rerr.Error()}
	}
	req.Header.Set("Authorization", auth)
	req.Header.Set("x-amz-date", amzDate)
	req.Header.Set("x-amz-content-sha256", payloadHash)
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	res, derr := httpClient(25*time.Second, false).Do(req)
	if derr != nil {
		return 0, nil, &appErr{"无法连接 S3 服务：" + derr.Error()}
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 16<<20))
	return res.StatusCode, data, nil
}

func s3Explain(status int, data []byte, what string) error {
	var x struct {
		Code    string `xml:"Code"`
		Message string `xml:"Message"`
	}
	_ = xml.Unmarshal(data, &x)
	code := x.Code
	switch {
	case code == "NoSuchBucket":
		return &appErr{what + "失败：存储桶不存在，请检查存储桶名称和区域"}
	case code == "InvalidAccessKeyId":
		return &appErr{what + "失败：Access Key ID 不正确或已失效"}
	case code == "SignatureDoesNotMatch" || status == 403:
		return &appErr{what + "失败：Secret Access Key 不正确（签名不匹配）或没有权限访问该存储桶（HTTP 403）"}
	case code == "AuthorizationHeaderMalformed" || code == "PermanentRedirect" || code == "WrongRegion":
		return &appErr{what + "失败：存储桶不在所填写的区域，请核对区域与 Endpoint"}
	case code == "RequestTimeTooSkewed":
		return &appErr{what + "失败：本机时间与服务器相差过大，请校准系统时间"}
	}
	return &appErr{fmt.Sprintf("%s失败：HTTP %d%s", what, status, map[bool]string{true: "（" + x.Message + "）", false: ""}[x.Message != ""])}
}

func s3Key(settings M, fileName string) string {
	prefix := strings.TrimSpace(str(settings["prefix"]))
	prefix = strings.TrimLeft(prefix, "/")
	if prefix != "" && !strings.HasSuffix(prefix, "/") {
		prefix += "/"
	}
	return prefix + fileName
}

func s3Pull(settings M) (M, error) {
	key := s3Key(settings, syncFileName)
	status, data, err := s3Do(settings, "GET", key, nil, "")
	if err != nil {
		return nil, err
	}
	if status == 404 {
		return nil, nil
	}
	if status < 200 || status >= 300 {
		return nil, s3Explain(status, data, "读取云端数据")
	}
	if strings.TrimSpace(string(data)) == "" {
		return nil, nil
	}
	var m M
	if json.Unmarshal(data, &m) != nil {
		return nil, &appErr{"云端同步文件不是有效的 JSON，可能已损坏"}
	}
	snap := normalizeSnapshot(m)
	if snap == nil {
		return nil, &appErr{"云端同步文件格式不正确"}
	}
	return snap, nil
}

func s3Push(settings M, snap M) error {
	body, _ := json.Marshal(snap)
	status, data, err := s3Do(settings, "PUT", s3Key(settings, syncFileName), body, "application/json; charset=utf-8")
	if err != nil {
		return err
	}
	if status < 200 || status >= 300 {
		return s3Explain(status, data, "上传云端数据")
	}
	return nil
}

func s3Test(settings M) (string, error) {
	key := s3Key(settings, fmt.Sprintf(".floatdo-probe-%d.json", nowMs()))
	status, data, err := s3Do(settings, "PUT", key, []byte(`{"probe":1}`), "application/json")
	if err != nil {
		return "", err
	}
	if status < 200 || status >= 300 {
		return "", s3Explain(status, data, "写入测试对象")
	}
	_, _, _ = s3Do(settings, "DELETE", key, nil, "")
	return fmt.Sprintf("S3 连接正常，目标对象：%s/%s", str(settings["bucket"]), syncFileName), nil
}

// providerSnapshot abstracts the three lite providers (folder / webdav / s3) with an optional file name.
type provider interface {
	Pull() (M, error)
	Push(M) error
	Test() (string, error)
}

type folderProvider struct {
	dir, fileName string
}

func (p folderProvider) Pull() (M, error)         { return folderPull(p.dir, p.fileName) }
func (p folderProvider) Push(s M) error           { return folderPush(p.dir, p.fileName, s) }
func (p folderProvider) Test() (string, error) {
	if strings.TrimSpace(p.dir) == "" {
		return "", &appErr{"请先填写同步文件夹路径"}
	}
	probe := filepath.Join(p.dir, fmt.Sprintf(".floatdo-probe-%d.json", nowMs()))
	if err := os.MkdirAll(p.dir, 0o755); err != nil {
		return "", &appErr{"无法创建同步文件夹：" + err.Error()}
	}
	if err := os.WriteFile(probe, []byte(`{"probe":1}`), 0o644); err != nil {
		return "", &appErr{"写入测试文件失败：" + err.Error()}
	}
	_ = os.Remove(probe)
	return "同步文件夹可写，目标文件：" + filepath.Join(p.dir, syncFileName), nil
}

type webdavProvider struct{ settings M }

func (p webdavProvider) Pull() (M, error) {
	// test file path variant not needed; remotePath is used as-is
	return webdavPull(p.settings)
}
func (p webdavProvider) Push(s M) error { return webdavPush(p.settings, s) }
func (p webdavProvider) Test() (string, error) {
	// write a probe next to the sync file, then delete is not supported by all servers; attempt PUT + PUT sync test.
	probe := cloneM(p.settings)
	rp := str(probe["remotePath"])
	if rp == "" {
		rp = "/floatdo/floatdo-sync.json"
	}
	idx := strings.LastIndex(rp, "/")
	if idx < 0 {
		idx = 0
	}
	probe["remotePath"] = rp[:idx+1] + fmt.Sprintf(".floatdo-probe-%d.json", nowMs())
	base := strings.TrimRight(strings.TrimSpace(str(probe["url"])), "/")
	if !strings.HasPrefix(base, "http://") && !strings.HasPrefix(base, "https://") {
		return "", &appErr{"请填写 WebDAV 地址，例如 http://192.168.1.10:5005 或 https://nas.example.com:5006"}
	}
	remote := "/" + strings.TrimLeft(str(probe["remotePath"]), "/")
	res, _, err := webdavRequest("PUT", base+"/"+encodeSegments(remote), map[string]string{"Content-Type": "application/json"}, []byte(`{"probe":1}`), str(probe["username"]), str(probe["password"]), truthy(probe["allowSelfSigned"]))
	if err != nil {
		return "", err
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return "", webdavExplain(res.StatusCode, "写入测试文件")
	}
	return fmt.Sprintf("WebDAV 连接正常，目标文件：%s", rp), nil
}

type s3Provider struct{ settings M }

func (p s3Provider) Pull() (M, error)        { return s3Pull(p.settings) }
func (p s3Provider) Push(s M) error          { return s3Push(p.settings, s) }
func (p s3Provider) Test() (string, error)   { return s3Test(p.settings) }

func (s *Store) makeProvider(providerName string) (provider, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	syncCfg, _ := s.cfg["sync"].(M)
	switch providerName {
	case "folder":
		f, _ := syncCfg["folder"].(M)
		return folderProvider{dir: str(f["dir"])}, nil
	case "webdav":
		w, _ := syncCfg["webdav"].(M)
		cp := cloneM(w)
		cp["password"] = str(s.secrets["sync.webdav.password"])
		return webdavProvider{settings: cp}, nil
	case "s3":
		cfg, _ := syncCfg["s3"].(M)
		cp := cloneM(cfg)
		cp["accessKeyId"] = str(s.secrets["sync.s3.accessKeyId"])
		cp["secretKey"] = str(s.secrets["sync.s3.secretKey"])
		return s3Provider{settings: cp}, nil
	case "gdrive":
		return nil, &appErr{"轻量版暂未内置 Google Drive 直连，请使用「本地文件夹 / 群晖 WebDAV / S3 兼容存储」"}
	}
	return nil, &appErr{"还没有选择同步方式"}
}

// ensure sort import is used (team sync sorts members etc. elsewhere)
var _ = sort.Strings
