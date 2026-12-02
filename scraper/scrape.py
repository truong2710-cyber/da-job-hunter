#!/usr/bin/env python3
"""Daily job aggregator for Data Analyst / BI / Data roles in Vietnam.

Sources: VietnamWorks, LinkedIn (guest API), TopDev, Vieclam24h, Glints, CareerViet.
Output: site/data/jobs.json (merged with history), site/data/history.json (daily stats).
Only uses the Python standard library so it runs anywhere (GitHub Actions included).
"""
import gzip, html, json, os, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request, zlib
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "site", "data")
PROFILE = json.load(open(os.path.join(ROOT, "scraper", "profile.json"), encoding="utf-8"))
VN_TZ = timezone(timedelta(hours=7))
NOW = datetime.now(VN_TZ)
TODAY = NOW.strftime("%Y-%m-%d")
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
LOG = []


def log(*a):
    msg = " ".join(str(x) for x in a)
    print(msg, flush=True)
    LOG.append(msg)


def fetch(url, data=None, headers=None, timeout=30, retries=2):
    h = {"User-Agent": UA, "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8", "Accept-Encoding": "gzip, deflate"}
    h.update(headers or {})
    for i in range(retries + 1):
        try:
            req = urllib.request.Request(url, data=data, headers=h)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read()
                enc = r.headers.get("Content-Encoding", "")
            if enc == "gzip" or raw[:2] == b"\x1f\x8b":
                try:
                    raw = gzip.decompress(raw)
                except Exception:
                    pass
            elif enc == "deflate":
                raw = zlib.decompress(raw)
            return raw.decode("utf-8", "ignore")
        except Exception as e:
            if i == retries:
                log("  ! fetch failed", url[:110], e)
                return ""
            time.sleep(2 + 3 * i)


def strip_html(s):
    if not s:
        return ""
    s = re.sub(r"<(br|/p|/li|/div)[^>]*>", "\n", s, flags=re.I)
    s = re.sub(r"<li[^>]*>", "• ", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s)
    s = re.sub(r"[ \t\xa0]+", " ", s)
    s = re.sub(r"\n\s*\n+", "\n", s)
    return s.strip()


def norm(s):
    """lowercase + strip Vietnamese diacritics for matching."""
    s = (s or "").lower().replace("đ", "d")
    s = unicodedata.normalize("NFD", s)
    return "".join(c for c in s if unicodedata.category(c) != "Mn")


def next_data(page):
    m = re.search(r'id="__NEXT_DATA__"[^>]*>(.*?)</script>', page, re.S)
    return json.loads(m.group(1)) if m else None


def city_of(text):
    t = norm(text)
    if "ha noi" in t or "hanoi" in t:
        return "Hà Nội"
    if "chi minh" in t or "hcm" in t or "sai gon" in t:
        return "Hồ Chí Minh"
    if "da nang" in t:
        return "Đà Nẵng"
    if "remote" in t or "tu xa" in t:
        return "Remote"
    return (text or "Khác").split(",")[-1].strip()[:40] or "Khác"


def job(source, sid, **kw):
    d = dict(id=f"{source}:{sid}", source=source, title="", company="", logo="", location="", salary="",
             salary_min=None, salary_max=None, url="", posted="", deadline="", desc="", skills=[], level="")
    d.update(kw)
    d["title"] = re.sub(r"\s+", " ", d["title"]).strip()
    d["company"] = re.sub(r"\s+", " ", d["company"] or "").strip()
    return d


def fmt_salary(smin, smax, cur="VND", empty="Thỏa thuận"):
    """Human readable salary; never prints 0-0."""
    smin, smax = smin or 0, smax or 0
    if not smin and not smax:
        return empty
    unit, div = ("triệu", 1e6) if cur == "VND" else (cur, 1)
    f = lambda v: f"{v / div:,.1f}".replace(".0", "") if div > 1 else f"{v:,.0f}"
    if smin and smax:
        return f"{f(smin)}-{f(smax)} {unit}" if smin != smax else f"{f(smax)} {unit}"
    return f"Từ {f(smin)} {unit}" if smin else f"Đến {f(smax)} {unit}"


def dmy(s):
    m = re.search(r"(\d{2})[-/](\d{2})[-/](\d{4})", s or "")
    return f"{m[3]}-{m[2]}-{m[1]}" if m else (s or "")[:10]


# ---------------------------------------------------------------- sources
def src_vietnamworks():
    out = []
    for q in PROFILE["queries"]:
        for page in range(2):
            body = json.dumps({"query": q, "hitsPerPage": 50, "page": page, "order": [{"field": "approvedOn", "value": "desc"}]}).encode()
            raw = fetch("https://ms.vietnamworks.com/job-search/v1.0/search", body, {"Content-Type": "application/json"})
            try:
                data = json.loads(raw).get("data", [])
            except Exception:
                data = []
            for x in data:
                locs = [w.get("address", "") for w in (x.get("workingLocations") or [])] or [x.get("address", "")]
                cur = x.get("salaryCurrency") or "VND"
                mul = 25000 if cur == "USD" else 1
                smin, smax = x.get("salaryMin") or None, x.get("salaryMax") or None
                out.append(job("VietnamWorks", x["jobId"], title=x.get("jobTitle", ""), company=x.get("companyName", ""),
                               logo=x.get("companyLogo", ""), location=city_of(" ".join(locs)),
                               salary=x.get("prettySalary", "") if x.get("isSalaryVisible") else "Thương lượng",
                               salary_min=smin * mul if smin and x.get("isSalaryVisible") else None,
                               salary_max=smax * mul if smax and x.get("isSalaryVisible") else None,
                               url=x.get("jobUrl", ""), posted=(x.get("approvedOn") or "")[:10], deadline=(x.get("expiredOn") or "")[:10],
                               desc=strip_html((x.get("jobDescription") or "") + "\n" + (x.get("jobRequirement") or "")),
                               skills=[s.get("skillName", "") for s in x.get("skills") or []], level=x.get("jobLevelVI", "")))
            if len(data) < 50:
                break
            time.sleep(1)
    return out


def src_linkedin():
    out, seen = [], set()
    for q in PROFILE["linkedin_queries"]:
        for start in (0, 25, 50):
            u = "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?" + urllib.parse.urlencode(
                {"keywords": q, "location": "Vietnam", "f_TPR": "r1209600", "start": start})
            page = fetch(u)
            cards = page.split('<div class="base-card')[1:]
            for c in cards:
                m = re.search(r"urn:li:jobPosting:(\d+)", c)
                if not m or m.group(1) in seen:
                    continue
                jid = m.group(1); seen.add(jid)
                g = lambda p: strip_html((re.search(p, c, re.S) or [None, ""])[1])
                logo = re.search(r'data-delayed-url="(https://media\.licdn[^"]+)"', c)
                out.append(job("LinkedIn", jid, title=g(r'base-search-card__title">(.*?)</h3>'),
                               company=g(r'base-search-card__subtitle">(.*?)</h4>'), logo=html.unescape(logo.group(1)) if logo else "",
                               location=city_of(g(r'job-search-card__location">(.*?)</span>')),
                               salary=g(r'job-search-card__salary-info">(.*?)</span>') or "Không công bố",
                               url=f"https://www.linkedin.com/jobs/view/{jid}/",
                               posted=(re.search(r'datetime="([\d-]+)"', c) or [None, ""])[1]))
            if len(cards) < 10:
                break
            time.sleep(1.5)
    # descriptions for relevant ones (cap to stay polite)
    n = fails = 0
    for j in out:
        if n >= 90 or fails >= 4 or not is_relevant(j):
            continue
        page = fetch(f"https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/{j['id'].split(':')[1]}", retries=0)
        if not page:
            fails += 1; time.sleep(5); continue
        fails = 0
        m = re.search(r'show-more-less-html__markup[^>]*>(.*?)</div>', page, re.S)
        if m:
            j["desc"] = strip_html(m.group(1))
        lv = re.search(r"Seniority level\s*</h3>\s*<span[^>]*>(.*?)</span>", page, re.S)
        if lv:
            j["level"] = strip_html(lv.group(1))
        n += 1
        time.sleep(0.8)
    return out


def src_topdev():
    out = []
    fields = "id,title,content,requirements,responsibilities,salary,published,refreshed,expires,skills_str,job_levels_str,addresses,detail_url,company"
    for q in PROFILE["queries"]:
        for page in (1, 2):
            u = ("https://api.topdev.vn/td/v2/jobs?" + urllib.parse.urlencode({"keyword": q, "page": page, "page_size": 30, "fields[job]": fields,
                                                                              "fields[company]": "display_name,image_logo"}))
            try:
                data = json.loads(fetch(u)).get("data", [])
            except Exception:
                data = []
            for x in data:
                if not x.get("title"):
                    continue
                sal = x.get("salary") or {}
                comp = x.get("company") or {}
                pub = x.get("refreshed") or x.get("published") or {}
                out.append(job("TopDev", x["id"], title=x["title"], company=comp.get("display_name", ""), logo=comp.get("image_logo", ""),
                               location=city_of(((x.get("addresses") or {}).get("sort_addresses") or "")),
                               salary=sal.get("value") or "Thương lượng" if isinstance(sal, dict) else str(sal),
                               url=x.get("detail_url", ""),
                               deadline=dmy((x.get("expires") or {}).get("date", "")),
                               posted=(pub.get("date") if isinstance(pub, dict) else str(pub))[:10] if pub else "",
                               desc=strip_html((x.get("content") or "") + "\n" + str(x.get("responsibilities") or "") + "\n" + str(x.get("requirements") or "")),
                               skills=[s.strip() for s in (x.get("skills_str") or "").split(",") if s.strip()], level=x.get("job_levels_str", "")))
            if len(data) < 10:
                break
    for j in out:  # topdev "posted" may be dd-mm-yyyy
        m = re.match(r"(\d{2})-(\d{2})-(\d{4})", j["posted"])
        if m:
            j["posted"] = f"{m[3]}-{m[2]}-{m[1]}"
    return out


def src_vieclam24h():
    out = []
    for q in PROFILE["queries"]:
        for page in (1, 2):
            pg = fetch("https://vieclam24h.vn/tim-kiem-viec-lam-nhanh?" + urllib.parse.urlencode({"q": q, "page": page}))
            nd = next_data(pg)
            try:
                items = nd["props"]["initialState"]["api"]["getJobList"]["data"]["items"]
            except Exception:
                items = []
            hrefs = dict((m[1], m[0]) for m in re.findall(r'href="(/[^"]*?id(\d+)\.html)', pg))
            for x in items:
                places = x.get("places") or "[]"
                try:
                    places = json.loads(places) if isinstance(places, str) else places
                except Exception:
                    places = []
                loc = ""
                if places:
                    lat = places[0].get("lat") or 0
                    loc = "Hà Nội" if lat > 20.3 else "Hồ Chí Minh" if 0 < lat < 11.6 else "Đà Nẵng" if 15.8 < lat < 16.3 else city_of(places[0].get("address", ""))
                emp = x.get("employer_info") or {}
                smin, smax = int(x.get("salary_min") or 0), int(x.get("salary_max") or 0)
                path = hrefs.get(str(x["id"]), f"/viec-lam/{x.get('title_slug','')}-id{x['id']}.html").replace("&amp;", "&").split("?")[0]
                out.append(job("Vieclam24h", x["id"], title=x.get("title", ""), company=emp.get("name", ""), logo=emp.get("logo", ""),
                               location=loc, salary=fmt_salary(smin, smax),
                               salary_min=smin or None, salary_max=smax or None, url="https://vieclam24h.vn" + path,
                               posted=datetime.fromtimestamp(int(x.get("approved_at") or x.get("created_at") or 0), VN_TZ).strftime("%Y-%m-%d"),
                               deadline=datetime.fromtimestamp(int(x.get("resume_apply_expired") or 0), VN_TZ).strftime("%Y-%m-%d") if x.get("resume_apply_expired") else "",
                               desc=strip_html((x.get("job_requirement") or "") + "\n" + (x.get("other_requirement") or "")),
                               skills=[t["name"] for t in (x.get("smart_tags") or []) if t.get("category") == "Skill"]))
            if len(items) < 20:
                break
            time.sleep(1)
    return out


def src_glints():
    out = []
    for q in PROFILE["glints_queries"]:
        pg = fetch("https://glints.com/vn/opportunities/jobs/explore?" + urllib.parse.urlencode({"keyword": q, "country": "VN", "locationName": "All Cities/Provinces"}))
        nd = next_data(pg)
        if not nd:
            continue
        ac = nd["props"].get("apolloCache") or {}
        ref = lambda r: ac.get((r or {}).get("__ref", ""), {}) if isinstance(r, dict) else {}
        for k, x in ac.items():
            if not k.startswith("Job:"):
                continue
            comp = ref(x.get("company"))
            loc = ref(x.get("location"))
            names = [loc.get("name", "")] + [ref(p).get("name", "") for p in loc.get("parents") or []]
            sal = ""
            smin = smax = None
            for s in x.get("salaries") or []:
                s = ref(s) or s
                lo, hi, cur = s.get("minAmount") or 0, s.get("maxAmount") or 0, s.get("CurrencyCode") or "VND"
                if not (lo or hi):
                    continue
                per_year = s.get("salaryMode") == "YEAR"
                sal = fmt_salary(lo, hi, cur, "") + ("/năm" if per_year else "")
                mul = {"VND": 1, "USD": 25000}.get(cur, 0) / (12 if per_year else 1)
                smin, smax = (lo * mul or None), (hi * mul or None)
                break
            skills = [ref(s.get("skill")).get("name", "") for s in x.get("skills") or []]
            slug = re.sub(r"[^a-z0-9]+", "-", norm(x.get("title", ""))).strip("-")
            logo = comp.get("logo", "")
            out.append(job("Glints", x["id"], title=x.get("title", ""), company=comp.get("brandName") or comp.get("name", ""),
                           logo=f"https://images.glints.com/unsafe/glints-dashboard.oss-ap-southeast-1.aliyuncs.com/company-logo/{logo}" if logo and not logo.startswith("http") else logo,
                           location=city_of(" ".join(names)), salary=sal or "Không công bố", salary_min=smin, salary_max=smax,
                           url=f"https://glints.com/vn/opportunities/jobs/{slug}/{x['id']}", posted=(x.get("updatedAt") or x.get("createdAt") or "")[:10],
                           skills=[s for s in skills if s],
                           level=f"{x.get('minYearsOfExperience','?')}-{x.get('maxYearsOfExperience','?')} năm KN" if x.get("minYearsOfExperience") is not None else ""))
        time.sleep(2)
    return out


def src_careerviet():
    out = []
    for slug in PROFILE["careerviet_slugs"]:
        pg = fetch(f"https://careerviet.vn/viec-lam/{slug}-k-vi.html")
        for blk in pg.split('class="job-item"')[1:]:
            m = re.search(r'class="job_link" data-id="([^"]+)"[^>]*title="([^"]*)"[^>]*href="([^"]+)"', blk)
            if not m:
                continue
            comp = re.search(r'class="company-name"[^>]*title="([^"]*)"', blk)
            sal = re.search(r'class="salary"><p>(?:<em[^>]*></em>)?(.*?)</p>', blk, re.S)
            loc = re.search(r'class="location" title="([^"]*)"', blk)
            logo = re.search(r'url=(https%3A[^&"]+)', blk)
            dl = re.search(r"Hạn nộp.{0,60}?<time>([\d/-]+)</time>", blk, re.S)
            upd = re.search(r"Cập nhật.{0,60}?<time>([\d/-]+)</time>", blk, re.S)
            deadline = dmy(dl[1]) if dl else ""
            left = re.search(r"chỉ còn.{0,60}?<time>(\d+)", blk, re.S)  # urgent cards show "N days left"
            if not deadline and left:
                deadline = (NOW + timedelta(days=int(left[1]))).strftime("%Y-%m-%d")
            href = m[3] if m[3].startswith("http") else "https://careerviet.vn" + m[3]
            out.append(job("CareerViet", m[1], title=html.unescape(m[2]), company=html.unescape(comp[1]) if comp else "",
                           logo=urllib.parse.unquote(logo[1]) if logo else "", location=city_of(loc[1] if loc else ""),
                           salary=strip_html(sal[1]) if sal else "", url=href,
                           posted=dmy(upd[1]) if upd else "", deadline=deadline))
        time.sleep(1)
    return out


# ---------------------------------------------------------------- expiry
def is_gone(url):
    """True only when the job page itself says it no longer exists."""
    try:
        urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=20).close()
    except urllib.error.HTTPError as e:
        return e.code in (404, 410)
    except Exception:
        pass
    return False


def fill_glints_deadlines(jobs, old):
    """Glints only exposes the closing date on the job page; fetch it once per job."""
    fails = 0
    for j in jobs:
        if j["source"] != "Glints" or j.get("deadline"):
            continue
        j["deadline"] = (old.get(j["id"]) or {}).get("deadline", "")
        if j["deadline"] or fails >= 3:
            continue
        page = fetch(j["url"], retries=0)
        if not page:
            fails += 1
            continue
        m = re.search(r'"validThrough"\s*:\s*"(\d{4}-\d{2}-\d{2})', page)
        j["deadline"] = m[1] if m else ""
        time.sleep(0.5)


# ---------------------------------------------------------------- scoring
def contains(text_n, kw):
    k = norm(kw)
    if re.fullmatch(r"[a-z0-9+#.]+", k) and len(k) <= 4:
        return re.search(r"(?<![a-z0-9])" + re.escape(k) + r"(?![a-z0-9])", text_n) is not None
    return k in text_n


def is_relevant(j):
    t = norm(j["title"])
    if any(contains(t, b) for b in PROFILE["title_block"]):
        return False
    return any(contains(t, k) for k in PROFILE["title_keep"])


def score(j):
    P = PROFILE
    title_n = norm(j["title"])
    text_n = norm(" ".join([j["title"], j.get("desc", ""), " ".join(j.get("skills", [])), j.get("level", "")]))
    pts, why = 0, []

    # 1. role fit from title (max 35)
    role = max([w for k, w in P["title_weights"].items() if contains(title_n, k)] or [8])
    pts += role
    # 2. skills overlap (max 35)
    matched = [s for s, alias in P["my_skills"].items() if any(contains(text_n, a) for a in alias)]
    missing = [s for s, alias in P["gap_skills"].items() if any(contains(text_n, a) for a in alias)]
    has_text = len(text_n) > len(title_n) + 80
    if matched or missing:
        ratio = len(matched) / (len(matched) + len(missing) * 0.7)
        pts += round(35 * min(1, ratio * min(1, len(matched) / 7 + 0.15)))
    else:
        pts += 14 if not has_text else 8  # unknown -> neutral
    # 3. domain (max 12)
    dom = [d for d in P["domain_bonus"] if contains(text_n, d)]
    if dom:
        pts += min(10, 4 + 2 * len(dom)); why.append("Ngành tài chính/ngân hàng – đúng thế mạnh")
    # 4. location (max 10)
    pts += {"Hà Nội": 10, "Remote": 8, "Hồ Chí Minh": 2}.get(j["location"], 0)
    # 5. seniority (max 8, can be negative)
    warn = []
    if any(contains(title_n, k) for k in P["too_junior"]):
        pts -= 12; warn.append("Vị trí intern/fresher – thấp hơn kinh nghiệm của bạn")
    elif any(contains(title_n, k) for k in P["too_senior"]):
        pts -= 6; warn.append("Vị trí quản lý – có thể yêu cầu kinh nghiệm quản lý team")
    else:
        pts += 8
    yrs = [int(y) for y in re.findall(r"(\d{1,2})\s*\+?\s*(?:nam|years?|yrs)", text_n) if 0 < int(y) < 20]
    if yrs and min(yrs) >= 6:
        pts -= 8; warn.append(f"Yêu cầu ~{min(yrs)}+ năm kinh nghiệm")
    for k, msg in P["warnings"].items():
        if contains(text_n, k):
            warn.append(msg)
    if j.get("salary_max") and j["salary_max"] < P["min_salary_vnd"]:
        pts -= 5; warn.append("Lương tối đa thấp hơn kỳ vọng")
    j["score"] = max(0, min(100, pts))
    j["matched"] = matched
    j["missing"] = missing
    j["warnings"] = list(dict.fromkeys(warn))
    j["why"] = why
    j["detail_known"] = has_text or bool(j.get("skills"))
    return j


def dedupe_key(j):
    return re.sub(r"[^a-z0-9]", "", norm(j["title"]))[:40] + "|" + re.sub(r"[^a-z0-9]", "", norm(j["company"]).replace("cong ty", "").replace("tnhh", "").replace("co phan", ""))[:20]


# ---------------------------------------------------------------- main
def main():
    os.makedirs(DATA, exist_ok=True)
    jobs_path, hist_path = os.path.join(DATA, "jobs.json"), os.path.join(DATA, "history.json")
    old = {}
    if os.path.exists(jobs_path):
        for j in json.load(open(jobs_path, encoding="utf-8")).get("jobs", []):
            old[j["id"]] = j

    fresh, counts = [], {}
    for name, fn in [("VietnamWorks", src_vietnamworks), ("TopDev", src_topdev), ("Vieclam24h", src_vieclam24h),
                     ("Glints", src_glints), ("CareerViet", src_careerviet), ("LinkedIn", src_linkedin)]:
        t0 = time.time()
        try:
            got = fn()
        except Exception as e:
            log(f"[{name}] ERROR {e}")
            got = []
        rel = [j for j in got if is_relevant(j)]
        uniq = {j["id"]: j for j in rel}
        counts[name] = len(uniq)
        log(f"[{name}] fetched {len(got)}, relevant {len(uniq)} in {time.time()-t0:.0f}s")
        fresh.extend(uniq.values())

    closed_path = os.path.join(DATA, "closed.json")
    closed = json.load(open(closed_path, encoding="utf-8")) if os.path.exists(closed_path) else {}

    def close(j, reason):
        closed[j["id"]] = {"title": j["title"], "company": j["company"], "date": TODAY, "reason": reason}

    fill_glints_deadlines(fresh, old)
    merged = {}
    for j in fresh:
        j = score(j)
        prev = old.get(j["id"])
        j["first_seen"] = prev["first_seen"] if prev else TODAY
        j["last_seen"] = TODAY
        if prev and not j.get("desc") and prev.get("desc"):
            j["desc"] = prev["desc"]; score(j)
        if j.get("deadline") and j["deadline"] < TODAY:
            close(j, "Hết hạn nộp hồ sơ")
            continue
        closed.pop(j["id"], None)
        merged[j["id"]] = j

    # jobs we knew about that did not show up in today's search results
    alive_urls = {j["url"] for j in merged.values()}
    for jid, j in old.items():
        if jid in merged or jid in closed or j["url"] in alive_urls:
            continue
        missing = (NOW.date() - datetime.strptime(j.get("last_seen", TODAY), "%Y-%m-%d").date()).days
        source_ok = counts.get(j["source"], 0) > 0
        if j.get("deadline") and j["deadline"] < TODAY:
            close(j, "Hết hạn nộp hồ sơ")
        elif source_ok and is_gone(j["url"]):
            close(j, "Tin đã bị gỡ")
        elif source_ok and missing > 3:
            close(j, "Không còn xuất hiện trên trang tuyển dụng")
        elif not source_ok and missing > 5:
            close(j, "Quá 5 ngày không kiểm tra được")
        else:
            j["stale"] = missing >= 1
            merged[jid] = j

    cutoff = (NOW - timedelta(days=90)).strftime("%Y-%m-%d")
    closed = {k: v for k, v in closed.items() if v["date"] >= cutoff}
    json.dump(closed, open(closed_path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    log(f"closed today: {sum(1 for v in closed.values() if v['date'] == TODAY)}")

    # cross-source duplicates: keep best-detailed one, remember alternates
    groups = {}
    for j in merged.values():
        groups.setdefault(dedupe_key(j), []).append(j)
    final = []
    for g in groups.values():
        g.sort(key=lambda x: (x.get("detail_known", False), len(x.get("desc", ""))), reverse=True)
        best = g[0]
        best["also_on"] = [{"id": o["id"], "source": o["source"], "url": o["url"]} for o in g[1:]]
        best["deadline"] = best.get("deadline") or max(o.get("deadline", "") for o in g)
        best["first_seen"] = min(o["first_seen"] for o in g)
        final.append(best)
    final.sort(key=lambda x: (-x["score"], x["first_seen"]), reverse=False)
    for j in final:
        j["desc"] = j.get("desc", "")[:2500]

    # skill demand stats
    demand = {}
    for j in final:
        for s in j["matched"] + j["missing"]:
            demand[s] = demand.get(s, 0) + 1
    payload = {"updated": NOW.isoformat(timespec="minutes"), "counts": counts, "total": len(final),
               "new_today": sum(1 for j in final if j["first_seen"] == TODAY), "skill_demand": demand,
               "my_skills": list(PROFILE["my_skills"].keys()), "jobs": final, "log": LOG[-40:]}
    json.dump(payload, open(jobs_path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

    hist = json.load(open(hist_path, encoding="utf-8")) if os.path.exists(hist_path) else []
    hist = [h for h in hist if h["date"] != TODAY] + [{"date": TODAY, "total": len(final), "new": payload["new_today"],
                                                        "hanoi": sum(1 for j in final if j["location"] == "Hà Nội"),
                                                        "good": sum(1 for j in final if j["score"] >= 70), "by_source": counts}]
    json.dump(hist[-120:], open(hist_path, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    log(f"DONE total={len(final)} new_today={payload['new_today']}")
    if len(final) == 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
