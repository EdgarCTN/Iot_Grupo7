"""Independent numerical oracle: stdin/stdout JSON Lines, standard library only."""
import itertools
import json
import math
import sys


def trace(case, profile, settings, target):
    readings = case["readings"]
    window = settings["n"]
    for i, (minute, value) in enumerate(readings):
        points = readings[max(0, i - window + 1): i + 1]
        slope = eta = None
        if profile == "backend" or len(points) == window:
            pairs = list(itertools.combinations(points, 2))
            denominator = math.fsum((tb - ta) ** 2 for (ta, _), (tb, _) in pairs)
            numerator = math.fsum((tb - ta) * (yb - ya) for (ta, ya), (tb, yb) in pairs)
            slope = numerator / denominator if denominator else 0
            if slope > settings["eta_min_slope"]:
                eta = (target - value) / slope
                if profile == "backend":
                    whole, fraction = divmod(max(0, eta) * 10, 1)
                    eta = (whole + int(fraction >= 0.5)) / 10
        if value >= target:
            state = "Alerta temprana"
        elif slope is None or slope <= settings["rise"]:
            state = "Normal"
        elif eta is not None and eta <= settings["horizon"]:
            state = "Alerta temprana"
        else:
            state = "En ascenso"
        yield {"t": minute, "slope": slope, "eta": eta, "status": state}


def main():
    request = json.load(sys.stdin)
    for case in request["cases"]:
        for profile in ("article", "backend"):
            for index, reading in enumerate(trace(case, profile, request["settings"], request["target"])):
                print(json.dumps({"id": case["id"], "profile": profile, "index": index, **reading},
                                 ensure_ascii=True, allow_nan=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
