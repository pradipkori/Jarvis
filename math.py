import sys, json
from sympy import *
from sympy.parsing.sympy_parser import parse_expr

def to_json(obj):
    return json.dumps(obj, ensure_ascii=False)

def main():
    raw = sys.stdin.read()
    data = json.loads(raw)
    q = data.get("query","").strip()
    task = data.get("task","auto")
    var = data.get("variable","x")
    x = symbols(var)

    try:
        if task == "differentiate":
            expr = sympify(q)
            res = diff(expr, x)
            print(to_json({"ok": True, "latex": latex(res), "text": str(res)}))
        elif task == "integrate":
            expr = sympify(q)
            res = integrate(expr, x)
            print(to_json({"ok": True, "latex": latex(res), "text": str(res)}))
        elif task == "solve":
            left, right = q.split("=")
            sol = solve(Eq(sympify(left), sympify(right)))
            print(to_json({"ok": True, "latex": latex(sol), "text": str(sol)}))
        elif task == "simplify":
            expr = sympify(q)
            res = simplify(expr)
            print(to_json({"ok": True, "latex": latex(res), "text": str(res)}))
        else:
            expr = sympify(q)
            res = simplify(expr)
            print(to_json({"ok": True, "latex": latex(res), "text": str(res)}))
    except Exception as e:
        print(to_json({"ok": False, "error": str(e)}))

if __name__ == "__main__":
    main()
