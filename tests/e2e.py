"""
교사 브라우저 1개 + 독립된 학생 브라우저 2개(+교실 화면 1개)로 실시간 기능을 검증합니다.
실행: 서버를 켠 뒤  python3 tests/e2e.py http://localhost:3000
"""
import json, sys, time, re, os
import urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
SHOTS = os.path.join(os.path.dirname(__file__), "screenshots")
os.makedirs(SHOTS, exist_ok=True)
results = []

def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("✅" if cond else "❌"), name, detail)

def post(path, body, headers=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")

def get(path, headers=None):
    req = urllib.request.Request(BASE + path, headers=headers or {})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()

with sync_playwright() as p:
    browser = p.chromium.launch()
    # 서로 독립된 브라우저 컨텍스트 (쿠키·localStorage 공유 안 함)
    tctx = browser.new_context(viewport={"width": 1400, "height": 900})
    dctx = browser.new_context(viewport={"width": 1600, "height": 900})
    actx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    bctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)

    # ── 교사: 세션 만들기
    T = tctx.new_page()
    T.goto(BASE + "/teacher")
    T.screenshot(path=f"{SHOTS}/01_teacher_setup.png", full_page=False)
    T.click("#btnCreate")
    expect(T.locator("#tCode")).to_have_text(re.compile(r"^\d{5}$"))
    code = T.locator("#tCode").inner_text()
    sid = T.evaluate("location.hash").split("=")[1]
    admin_key = T.evaluate(f"JSON.parse(localStorage.getItem('lp.teacher.sessions'))[0].key")
    print("세션 코드", code)

    # ── 교실 화면
    D = dctx.new_page()
    D.goto(f"{BASE}/display?c={code}")
    expect(D.locator(".q")).to_have_text("지금 내 기분은?")

    # ── 학생 2명: 같은 참여 링크
    A = actx.new_page(); B = bctx.new_page()
    A.goto(f"{BASE}/j/{code}"); B.goto(f"{BASE}/j/{code}")
    expect(A.locator(".q")).to_have_text("지금 내 기분은?")
    expect(B.locator(".q")).to_have_text("지금 내 기분은?")
    expect(T.locator("#tPart")).to_have_text("2")
    tokA = A.evaluate(f"localStorage.getItem('lp.token.{code}')")
    tokB = B.evaluate(f"localStorage.getItem('lp.token.{code}')")
    check("학생 두 기기가 서로 다른 익명 토큰을 받음", tokA and tokB and tokA != tokB)
    A.screenshot(path=f"{SHOTS}/02_student_waiting.png")

    # 투표 열기 → 학생 화면 자동 갱신
    T.click("#sOpen")
    expect(A.locator(".opt").first).to_be_visible(timeout=5000)
    expect(B.locator(".opt").first).to_be_visible(timeout=5000)
    check("투표 열기 후 학생 화면에 선택지가 자동 표시", True)

    # 1) 두 학생이 각각 투표 → 교사 화면 반영
    A.click(".opt[data-i='0']"); A.screenshot(path=f"{SHOTS}/03_student_selected.png")
    A.click("#send")
    B.click(".opt[data-i='1']")
    B.locator("#send").dblclick()   # 제출 버튼 연속 클릭
    expect(A.locator("h2")).to_have_text("제출 완료!")
    expect(B.locator("h2")).to_have_text("제출 완료!")
    t0 = time.time()
    expect(T.locator(".kpi").first).to_have_text(re.compile(r"^2\s*/"), timeout=5000)
    check("1) 두 학생 응답이 교사 화면에 반영", True, "(5초 제한 안에 반영)")
    bars_teacher = T.locator(".tally .bar .num").all_inner_texts()
    check("1) 교사 화면 선택지별 집계 정확", bars_teacher[0].startswith("1표") and bars_teacher[1].startswith("1표"), str(bars_teacher[:2]))
    T.screenshot(path=f"{SHOTS}/04_teacher_live_tally.png")

    # 2) 새로고침·중복 제출
    A.reload()
    expect(A.locator("h2")).to_have_text("제출 완료!")
    check("2) 새로고침 후 제출 완료 상태 복구", "내 선택" in A.locator(".panel").inner_text())
    item_id = json.loads(get(f"/api/s/{code}/state?t={tokA}")[1])["item"]["id"]
    codes = [post(f"/api/s/{code}/submit", {"token": tokA, "itemId": item_id, "choice": 3})[0] for _ in range(5)]
    st = json.loads(get(f"/api/admin/{sid}", {"x-admin-key": admin_key})[1])
    tally = st["states"][item_id]["tally"]
    check("2) 연속 제출·다른 선택 재제출해도 중복 집계 없음", tally["submitted"] == 2 and tally["counts"][3] == 0, f"submitted={tally['submitted']} counts={tally['counts']} 응답코드={codes}")

    # 3) 공개 전 교실 화면에는 제출 수만
    D.wait_for_timeout(500)
    dtext = D.locator("#main").inner_text()
    check("3) 공개 전 교실 화면: 막대그래프·득표 없음", D.locator(".bar").count() == 0 and "표 ·" not in dtext and "%" not in dtext)
    check("3) 공개 전 교실 화면: 제출 수 표시", D.locator("#count .n").inner_text() == "2")
    pub = json.loads(get(f"/api/s/{code}/state?view=display")[1])
    check("3) 공개 전 공개 API에도 집계 없음", "results" not in pub and "counts" in pub and "submitted" in pub["counts"] and len(pub["counts"]) == 1)
    D.screenshot(path=f"{SHOTS}/05_display_before_reveal.png")
    T.click("#sReveal")
    expect(D.locator(".bar")).to_have_count(5, timeout=5000)
    nums = D.locator(".bar .num").all_inner_texts()
    check("3) 교사 공개 후 교실 화면에 득표 수·비율 막대그래프", nums[0] == "1표 · 50%" and nums[1] == "1표 · 50%", str(nums[:2]))
    check("3) 동률은 그대로 표시(공동 최다)", D.locator(".bar.lead").count() == 2 and "공동 최다" in D.locator(".summary").inner_text())
    D.screenshot(path=f"{SHOTS}/06_display_after_reveal.png")

    # 4) 마감 후 제출 불가, 다음 문항 자동 갱신
    T.click("#sClose")
    late_status, late_body = post(f"/api/s/{code}/join", {})
    tokC = late_body["token"]
    c_status, c_body = post(f"/api/s/{code}/submit", {"token": tokC, "itemId": item_id, "choice": 0})
    check("4) 마감된 문항에 제출하면 서버가 거부", c_status == 409, f"{c_status} {c_body.get('error')}")
    T.click("#sNext")   # 짝 대화
    expect(A.locator(".card-talk")).to_be_visible(timeout=5000)
    expect(B.locator(".card-talk")).to_be_visible(timeout=5000)
    check("4) 다음 활동으로 이동하면 학생 화면 자동 갱신", True)
    T.click("#sDraw")
    expect(D.locator(".talk .card")).not_to_contain_text("카드를 뽑아", timeout=5000)
    D.screenshot(path=f"{SHOTS}/07_display_talk_card.png")
    A.screenshot(path=f"{SHOTS}/08_student_talk.png")
    T.click("#sNext")   # 추억 투표 1
    expect(A.locator(".q")).to_have_text("우리 반이 가장 함께 웃었던 순간은 언제였어?", timeout=5000)
    T.click("#sOpen")
    expect(A.locator(".opt").first).to_be_visible(timeout=5000)
    A.click("#skipBtn")
    B.click(".opt[data-i='2']"); B.click("#send")
    expect(T.locator(".kpi").first).to_have_text(re.compile(r"^2\s*/"), timeout=5000)
    T.click("#sReveal")
    expect(D.locator(".bar")).to_have_count(5, timeout=5000)
    nums = D.locator(".bar .num").all_inner_texts()
    check("유효 응답 기준 비율(건너뛰기 제외)", nums[2] == "1표 · 100%" and "건너뜀 1명 제외" in D.locator(".summary").inner_text(), str(nums))

    # 5) 학생 링크로 교사 기능 실행 불가
    html = get(f"/j/{code}")[1]
    stA = get(f"/api/s/{code}/state?t={tokA}")[1]
    check("5) 학생 페이지·상태 응답에 관리 키·세션 ID 없음", admin_key not in html and admin_key not in stA and sid not in stA and sid not in html)
    s1 = post(f"/api/admin/{sid}/action", {"action": "reveal"})[0]
    s2 = post(f"/api/admin/{sid}/action", {"action": "end"}, {"x-admin-key": tokA})[0]
    s3 = get(f"/api/admin/{sid}/stream?key={tokA}")[0]
    s4 = A.evaluate(f"""fetch('/api/admin/{sid}/action', {{method:'POST', headers:{{'Content-Type':'application/json'}}, body: JSON.stringify({{action:'wipe'}})}}).then(r=>r.status)""")
    check("5) 키 없이·학생 토큰으로 교사 API 호출 시 403", s1 == 403 and s2 == 403 and s3 == 403 and s4 == 403, f"{s1},{s2},{s3},{s4}")
    # 퀴즈 정답이 공개 전 학생에게 노출되지 않는지
    T.click("[data-go='8']")
    expect(A.locator(".q")).to_have_text("단서를 보고 어떤 행사였는지 맞혀 봐!", timeout=5000)
    q = json.loads(get(f"/api/s/{code}/state?t={tokA}")[1])
    check("퀴즈 정답은 공개 전 학생에게 전송되지 않음", "answer" not in json.dumps(q))
    T.click("#sOpen"); expect(A.locator(".opt").first).to_be_visible(timeout=5000)
    A.screenshot(path=f"{SHOTS}/09_student_quiz.png")
    # 순서 맞추기 화면
    T.click("[data-go='12']"); T.click("#sOpen")
    expect(B.locator(".order-row").first).to_be_visible(timeout=5000)
    B.screenshot(path=f"{SHOTS}/10_student_order.png")
    # 응원: 승인한 문장만 공개
    T.click("[data-go='13']"); T.click("#sOpen")
    expect(A.locator("#cheerText")).to_be_visible(timeout=5000)
    A.fill("#cheerText", "중학교에서도 복도에서 만나면 크게 인사하자!")
    A.click("#send")
    B.fill("#cheerText", "승인 안 된 문장"); B.click("#send")
    expect(T.locator(".cheer")).to_have_count(2, timeout=5000)
    D.wait_for_timeout(400)
    check("응원: 승인 전에는 교실 화면에 문장 없음", D.locator(".note").count() == 0)
    T.locator(".cheer", has_text="크게 인사").locator("[data-st='approved']").click()
    expect(D.locator(".note")).to_have_count(1, timeout=5000)
    check("응원: 승인한 문장만 교실 화면에 공개", "승인 안 된" not in D.locator("#main").inner_text())
    T.screenshot(path=f"{SHOTS}/11_teacher_cheer.png")
    D.screenshot(path=f"{SHOTS}/12_display_cheer.png")

    # 세션 종료 → 학생 제출 차단
    T.click("#btnMenu"); T.once("dialog", lambda d: d.accept()); T.click("#mEnd")
    expect(A.locator("h2")).to_have_text("오늘 활동이 끝났어요", timeout=5000)
    e_status = post(f"/api/s/{code}/join", {})[0]
    check("세션 종료 후 새 입장 차단", e_status == 410)
    browser.close()

passed = sum(1 for r in results if r[1])
print(f"\n결과: {passed}/{len(results)} 통과")
json.dump([{"name": n, "ok": o, "detail": d} for n, o, d in results], open(os.path.join(os.path.dirname(__file__), "e2e-result.json"), "w"), ensure_ascii=False, indent=1)
sys.exit(0 if passed == len(results) else 1)
