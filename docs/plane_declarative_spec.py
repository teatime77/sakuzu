"""平面作図の宣言的仕様。実行用の実装ではない。

対象・対応・未解決事項は plane_declarative_spec.md を参照する。
型注釈の input は利用者指定、state は保存値、owned は唯一の所有辺、
value は値としての包含。注釈なしの ReferenceType は非所有の弱参照。
@property は呼出時の計算、@at は指定境界でだけ要求する事後条件、
@contract は共通機能の外部契約。後二者の実装は作らない。
宣言の bool は命題であり、イベントハンドラや再計算エンジンではない。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from math import atan2, cos, isfinite, pi, sin, sqrt
from typing import Annotated, Literal
from weakref import ReferenceType as Ref


# 複素数は座標の値表現だけに使用する。実部がx、虚部がy。
#: 複素数の実部をx、虚部をyとする座標の値表現。
Vec2 = complex
#: 既定の前景色。
FOREGROUND = "white"
#: 既定の背景色。
BACKGROUND = "#003000"
#: 直線・正半直線・逆半直線・線分の保存値。
LineKind = Literal[0, 1, 2, 3]  # 直線、正半直線、逆半直線、線分。
#: 通常表示と各強調表示を識別する値。
Mode = Literal["none", "depend", "target", "target1", "target2"]
#: 属性変更に格納できる単純な値。
Scalar = str | float | int | bool | None


def dot(a: Vec2, b: Vec2) -> float:
    """複素座標の実部・虚部を二成分として内積を求める。

    Args:
        a: 一方の比較・演算対象。
        b: 他方の比較・演算対象。

    Returns:
        二ベクトルの内積。
    """
    return (a.conjugate() * b).real


def unit(v: Vec2) -> Vec2:
    """ゼロを保ち、それ以外のベクトルを単位化する。

    Args:
        v: 入力ベクトルまたは丸める数値。

    Returns:
        ゼロまたは同方向の単位ベクトル。
    """
    return 0j if abs(v) == 0 else v / abs(v)


def theta(v: Vec2) -> float:
    """複素座標の偏角を求める。

    Args:
        v: 入力ベクトルまたは丸める数値。

    Returns:
        atan2で求めた角度。単位はrad。
    """
    return atan2(v.imag, v.real)


def polar(radius: float, angle: float) -> Vec2:
    """半径と偏角を複素座標へ変換する。

    Args:
        radius: 作図座標で表す半径。
        angle: 偏角。単位はrad。

    Returns:
        指定した極座標に対応するベクトル。
    """
    return radius * complex(cos(angle), sin(angle))


def projected(p: Vec2, anchor: Vec2, direction: Vec2) -> Vec2:
    """基準点と与えられた方向を使って射影式を評価する。

    Args:
        p: 判定・変換・配置する点または座標。
        anchor: 射影の基準位置。
        direction: 射影に使用する方向。関数内では単位化しない。

    Returns:
        anchor + direction * dot(direction, p - anchor)。

    実際の射影式。directionの単位化を勝手に追加しない。
    """
    return anchor + direction * dot(direction, p - anchor)


def radial(p: Vec2, center: Vec2, radius: float) -> Vec2:
    """指定位置の方向を保って支持円上へ移す。

    Args:
        p: 判定・変換・配置する点または座標。
        center: 支持円の中心座標。
        radius: 作図座標で表す半径。

    Returns:
        中心から指定半径だけ離れた座標。
    """
    return center + polar(radius, theta(p - center))


def geometric_equal_length(a: LengthSymbol, b: LengthSymbol) -> bool:
    """登録事実と区別して、座標から定める長さの一致を調べる。

    Args:
        a: 一方の比較・演算対象。
        b: 他方の比較・演算対象。

    Returns:
        二つの長さが一致すればTrue。

    数学的等長。登録済み等長とは別の述語。
    """
    return a.length == b.length


def geometric_parallel(a: Line, b: Line) -> bool:
    """非ゼロの二方向の外積から平行を判定する。

    Args:
        a: 一方の比較・演算対象。
        b: 他方の比較・演算対象。

    Returns:
        両方向が非ゼロかつ平行ならTrue。
    """
    return a.direction != 0j and b.direction != 0j and (a.direction.conjugate() * b.direction).imag == 0


def geometric_perpendicular(a: Line, b: Line) -> bool:
    """非ゼロの二方向の内積から垂直を判定する。

    Args:
        a: 一方の比較・演算対象。
        b: 他方の比較・演算対象。

    Returns:
        両方向が非ゼロかつ内積がゼロならTrue。
    """
    return a.direction != 0j and b.direction != 0j and dot(a.direction, b.direction) == 0


@dataclass(eq=False)
class Entity:
    #: 対象を識別するID。
    """表示・発話・依存順を持つ作図要素の宣言。
    """
    id: Annotated[str, "state"]
    #: 依存計算での順序。未設定の場合はNone。
    order: Annotated[int | None, "state"] = None
    #: 通常の表示対象かどうか。
    visible: Annotated[bool, "input"] = True
    #: 説明の発話を抑止する指定。
    mute: Annotated[bool, "input"] = False
    #: 説明後の待機時間。単位は秒。
    interval: Annotated[float, "input"] = 1.0
    #: 表示の強調状態。
    mode: Annotated[Mode, "state"] = "none"
    #: ポインターが近傍にある状態。
    is_over: Annotated[bool, "state"] = False


@dataclass(eq=False)
class Shape(Entity):
    #: 図形またはツールの名前。
    """描画属性・名称・制約を持つ図形の宣言。
    """
    name: Annotated[str, "input"] = ""
    #: 描画色または数式の強調色。
    color: Annotated[str, "input"] = FOREGROUND
    #: 図形の線幅。単位はpx。
    line_width: Annotated[float, "input"] = 3.0
    #: 名称表示への非所有参照。
    caption: Ref[TextBlock] | None = None
    #: 適用する制約への非所有参照列。
    constraints: tuple[Ref[Constraint], ...] = ()


@dataclass(eq=False)
class Point(Shape):
    """保存座標と支持図形への所属を持つ点。
    """
    # 定義点でも実体の座標は保存値。常時の導出値へ置き換えない。
    #: 保存する作図座標。
    position: Annotated[Vec2, "input-or-state"]
    #: 点を所属させる支持図形への非所有参照。
    bound: Ref[Line | CircleArc] | None = None
    #: 移動開始時の座標。
    drag_start: Annotated[Vec2 | None, "state"] = None

    @at("relations-registered")
    def registered_bound(self, relations: Relations) -> bool:
        """支持図形への所属が登録済みである条件を表す。

        Args:
            relations: 照会する登録済みの幾何関係。

        Returns:
            所属先がないか、対応する所属登録があればTrue。
        """
        return (self.bound is None
                or (isinstance(self.bound(), Line) and relations.on_line(self, self.bound()))
                or (isinstance(self.bound(), CircleArc) and relations.on_circle(self, self.bound())))


@dataclass(eq=False)
class Line(Shape):
    #: 基準となる端点または角への非所有参照。
    """基準点・線種・保存された方向を持つ線。
    """
    a: Ref[Point]
    #: 線種・長さ印・数式ノード・描画要素の種類。
    kind: Annotated[LineKind, "input"] = 0
    #: 線の保存された方向。
    direction: Annotated[Vec2, "state"]

    @at("relations-registered")
    def registered_anchor(self, relations: Relations) -> bool:
        """線の基準点が線上に登録されている条件を表す。

        Args:
            relations: 照会する登録済みの幾何関係。

        Returns:
            基準点の所属が登録済みならTrue。
        """
        return relations.on_line(self.a(), self)


@dataclass(eq=False)
class LineByPoints(Line):
    #: 他方の端点または角への非所有参照。
    """二点から方向を定める線。
    """
    b: Ref[Point]
    #: 線種・長さ印・数式ノード・描画要素の種類。
    kind: Annotated[LineKind, "input"] = 3

    @at("created", "recalculated")
    def equation(self) -> bool:
        """二点の差を単位化した方向が保存方向と一致する条件を表す。

        Returns:
            指定した境界で対応する等式が成立すればTrue。
        """
        return self.direction == unit(self.b().position - self.a().position)

    @at("relations-registered")
    def registered_endpoints(self, relations: Relations) -> bool:
        """両端点がこの支持線または支持円上に登録されている条件を表す。

        Args:
            relations: 照会する登録済みの幾何関係。

        Returns:
            両方の所属が登録済みならTrue。
        """
        return relations.on_line(self.a(), self) and relations.on_line(self.b(), self)


@dataclass(eq=False)
class ParallelLine(Line):
    #: 方向を参照する基準線。
    """基準線と同じ方向を持つ線。
    """
    base: Ref[Line]

    @at("created", "recalculated")
    def equation(self) -> bool:
        """基準線と保存方向が一致する条件を表す。

        Returns:
            指定した境界で対応する等式が成立すればTrue。
        """
        return self.direction == self.base().direction


@dataclass(eq=False)
class PerpendicularLine(Line):
    #: 方向を参照する基準線。
    """基準線に垂直な方向を持つ線。
    """
    base: Ref[Line]

    @at("created", "recalculated")
    def equation(self) -> bool:
        """基準線を90度回転して単位化した方向との一致条件を表す。

        Returns:
            指定した境界で対応する等式が成立すればTrue。
        """
        return self.direction == unit(1j * self.base().direction)


@dataclass(eq=False)
class LineIntersection(Point):
    #: 一方の線への非所有参照。
    """二つの支持直線の交点。
    """
    line_a: Ref[Line]
    #: 他方の線への非所有参照。
    line_b: Ref[Line]

    @at("created", "recalculated")
    def equation(self) -> bool:
        """二直線の計算上の交点と保存座標の一致条件を表す。

        Returns:
            指定した境界で対応する等式が成立すればTrue。
        """
        return self.position == line_intersection(self.line_a(), self.line_b())

    @at("relations-registered")
    def registered_lines(self, relations: Relations) -> bool:
        """交点が両方の線上に登録されている条件を表す。

        Args:
            relations: 照会する登録済みの幾何関係。

        Returns:
            二線への所属がともに登録済みならTrue。
        """
        return relations.on_line(self, self.line_a()) and relations.on_line(self, self.line_b())


@dataclass(eq=False)
class CircleArc(Shape):
    #: 中心点への非所有参照。
    """中心と半径の契約を共有する円・円弧。
    """
    center: Ref[Point]

    @property
    def radius(self) -> float:
        """具体的な円・円弧の定義に従って半径を求める。

        Returns:
            作図座標の単位で表す半径。

        具体的な円・円弧が下記の式で定義する。
        """
        ...

    @at("relations-registered")
    def registered_center(self, relations: Relations) -> bool:
        """中心点と円・円弧との対応が登録されている条件を表す。

        Args:
            relations: 照会する登録済みの幾何関係。

        Returns:
            同一の中心と曲線の組があればTrue。
        """
        return any(p() is self.center() and c() is self for p, c in relations.centers)


@dataclass(eq=False)
class CircleByPoint(CircleArc):
    #: 半径と始方向を指定する円周点への非所有参照。
    """中心と円周点から半径を定める円。
    """
    point: Ref[Point]

    @property
    def radius(self) -> float:
        """具体的な円・円弧の定義に従って半径を求める。

        Returns:
            作図座標の単位で表す半径。
        """
        return abs(self.point().position - self.center().position)

    @at("relations-registered")
    def registered_circumference_point(self, relations: Relations) -> bool:
        """円周点の所属が登録されている条件を表す。

        Args:
            relations: 照会する登録済みの幾何関係。

        Returns:
            この円上の点として登録済みならTrue。
        """
        return relations.on_circle(self.point(), self)


@dataclass(eq=False)
class CircleByRadius(CircleArc):
    #: 半径を与える長さ記号または円・円弧への非所有参照。
    """長さ記号を半径に使う円。
    """
    source: Ref[LengthSymbol]

    @property
    def radius(self) -> float:
        """具体的な円・円弧の定義に従って半径を求める。

        Returns:
            作図座標の単位で表す半径。
        """
        return self.source().length


@dataclass(eq=False)
class ArcByPoint(CircleByPoint):
    """中心・始点・終点を持つ円弧。
    """
    # pointは始点、endは終点。生成直後の終点補正は保証しない。
    #: 終点への非所有参照。生成直後の補正は保証しない。
    end: Ref[Point]

    @property
    def angles(self) -> tuple[float, float]:
        """二つの境界方向を偏角へ変換する。

        Returns:
            始角と終角。単位はrad。
        """
        return (theta(self.point().position - self.center().position),
                theta(self.end().position - self.center().position))

    @at("recalculated")
    def equation(self, candidate: Vec2) -> bool:
        """候補位置を支持円へ補正した終点との一致条件を表す。

        Args:
            candidate: 補正前の候補座標。

        Returns:
            指定した境界で対応する等式が成立すればTrue。
        """
        return self.end().position == radial(candidate, self.center().position, self.radius)

    @at("relations-registered")
    def registered_end(self, relations: Relations) -> bool:
        """円弧の終点の所属が登録されている条件を表す。

        Args:
            relations: 照会する登録済みの幾何関係。

        Returns:
            この支持円上の点として登録済みならTrue。
        """
        return relations.on_circle(self.end(), self)


@dataclass(eq=False)
class ArcByRadius(CircleArc):
    #: 半径を与える長さ記号または円・円弧への非所有参照。
    """既存の長さまたは円の半径と始終角を使う円弧。
    """
    source: Ref[LengthSymbol | CircleArc]
    #: 円弧の保存された始角。単位はrad。
    start: Annotated[float, "input-or-state"]
    #: 保存された終角。単位はrad。
    end: Annotated[float, "input-or-state"]
    #: 生成する一方の端点への非所有参照。
    point_a: Ref[Point]
    #: 生成する他方の端点への非所有参照。
    point_b: Ref[Point]

    @property
    def radius(self) -> float:
        """具体的な円・円弧の定義に従って半径を求める。

        Returns:
            作図座標の単位で表す半径。
        """
        return self.source().length if isinstance(self.source(), LengthSymbol) else self.source().radius

    @at("created", "recalculated")
    def equation(self) -> bool:
        """保存された半径・始終角と二端点座標の一致条件を表す。

        Returns:
            指定した境界で対応する等式が成立すればTrue。
        """
        return (self.point_a().position == self.center().position + polar(self.radius, self.start)
                and self.point_b().position == self.center().position + polar(self.radius, self.end))

    @at("created")
    def initial_endpoints(self) -> bool:
        """生成時に補助端点を非表示にする条件を表す。

        Returns:
            二端点がともに非表示ならTrue。
        """
        return not self.point_a().visible and not self.point_b().visible

    @at("relations-registered")
    def registered_endpoints(self, relations: Relations) -> bool:
        """両端点がこの支持線または支持円上に登録されている条件を表す。

        Args:
            relations: 照会する登録済みの幾何関係。

        Returns:
            両方の所属が登録済みならTrue。
        """
        return relations.on_circle(self.point_a(), self) and relations.on_circle(self.point_b(), self)

    @at("point-adjusted")
    def adjustment(self, point: Point, candidate: Vec2) -> bool:
        """円弧上への位置補正と始終角更新の事後条件を表す。

        Args:
            point: 補正または照会する点。
            candidate: 補正前の候補座標。

        Returns:
            位置と対応する角度の条件が成立すればTrue。
        """
        return (point.position == radial(candidate, self.center().position, self.radius)
                and (self.start if point is self.point_a() else self.end)
                == theta(candidate - self.center().position))


@dataclass(eq=False)
class Ellipse(Shape):
    #: 中心点への非所有参照。
    """中心・軸上点・保存された第二半径を持つ楕円。
    """
    center: Ref[Point]
    #: 第一軸を指定する点への非所有参照。
    x_point: Ref[Point]
    #: 保存された第二半径。
    radius_y: Annotated[float, "state"]

    @property
    def radius_x(self) -> float:
        """中心と軸上点の距離から第一半径を求める。

        Returns:
            第一半径。
        """
        return abs(self.x_point().position - self.center().position)

    @property
    def rotation(self) -> float:
        """第一軸の偏角を表示用の回転方向へ変換する。

        Returns:
            偏角の符号を反転した角度。単位はrad。
        """
        return -theta(self.x_point().position - self.center().position)

    @at("created")
    def second_radius(self, third_position: Vec2) -> bool:
        """第三位置の射影から求める第二半径の生成時条件を表す。

        Args:
            third_position: 第二半径を指定する第三の位置。

        Returns:
            現行の射影式による距離と保存値が一致すればTrue。
        """
        # 元ソースの絶対座標の使用を保持する。
        return self.radius_y == abs(third_position - projected(
            third_position, self.center().position, self.x_point().position
        ))


@dataclass(eq=False)
class PairIntersection(Shape):
    #: 一方の支持直線または支持円。
    """直線と円、または二円の二交点。
    """
    left: Ref[Line | CircleArc]
    #: 他方の支持円。
    right: Ref[CircleArc]
    #: 生成する一方の端点への非所有参照。
    point_a: Ref[Point]
    #: 生成する他方の端点への非所有参照。
    point_b: Ref[Point]

    @at("created", "recalculated")
    def equation(self) -> bool:
        """支持図形の二交点と保存端点の一致条件を表す。

        Returns:
            指定した境界で対応する等式が成立すればTrue。
        """
        return (self.point_a().position, self.point_b().position) == support_intersections(
            self.left(), self.right()
        )


@dataclass(eq=False)
class Polygon(Shape):
    #: 循環順の頂点への非所有参照列。
    """循環順の頂点と辺を持つ多角形。
    """
    points: tuple[Ref[Point], ...]
    #: 頂点を結ぶ各辺への非所有参照列。
    lines: tuple[Ref[Line], ...]

    @at("relations-registered")
    def sides_exist(self, relations: Relations) -> bool:
        """隣り合う頂点が各辺に所属するという登録条件を表す。

        Args:
            relations: 照会する登録済みの幾何関係。

        Returns:
            すべての辺について両端の所属が登録済みならTrue。
        """
        return all(relations.on_line(self.points[i](), self.lines[i]())
                   and relations.on_line(self.points[(i + 1) % len(self.points)](), self.lines[i]())
                   for i in range(len(self.points)))


class Triangle(Polygon):
    """三角形の型。
    """
    pass


class Quadrilateral(Polygon):
    """四角形の型。
    """
    pass


@dataclass(eq=False)
class Angle(Shape):
    #: 一方の線への非所有参照。
    """二線の正逆方向と共通点から定める角記号。
    """
    line_a: Ref[Line]
    #: 他方の線への非所有参照。
    line_b: Ref[Line]
    #: 線Aをたどる正逆の指定。
    direction_a: Annotated[int, "state"]
    #: 線Bをたどる正逆の指定。
    direction_b: Annotated[int, "state"]
    #: 共通頂点への非所有参照。
    intersection: Ref[Point]
    #: 角印の種類。0は直角。
    mark: Annotated[int, "input"] = 1
    #: 生成時に控えた線A側の方向。
    initial_a: Annotated[Vec2, "state"]
    #: 生成時に控えた線B側の方向。
    initial_b: Annotated[Vec2, "state"]
    #: 外側の角印として扱う指定。
    outer: Annotated[bool, "state"] = False

    @property
    def rays(self) -> tuple[Vec2, Vec2]:
        """各線の正逆指定を保存方向へ掛ける。

        Returns:
            角を構成する二つの方向ベクトル。
        """
        return (self.direction_a * self.line_a().direction,
                self.direction_b * self.line_b().direction)

    @property
    def angles(self) -> tuple[float, float]:
        """二つの境界方向を偏角へ変換する。

        Returns:
            始角と終角。単位はrad。
        """
        return tuple(theta(v) for v in self.rays)

    @at("created")
    def initial_directions(self) -> bool:
        """生成時に控えた二方向が現在の定義と一致する条件を表す。

        Returns:
            二方向の組が一致すればTrue。
        """
        return (self.initial_a, self.initial_b) == self.rays


@dataclass(eq=False)
class LengthSymbol(Shape):
    #: 基準となる端点または角への非所有参照。
    """二点間の長さと等長印を表す記号。
    """
    a: Ref[Point]
    #: 他方の端点または角への非所有参照。
    b: Ref[Point]
    #: 線種・長さ印・数式ノード・描画要素の種類。
    kind: Annotated[int, "input"] = 0
    #: 関連する線への非所有参照。
    line: Ref[Line] | None = None
    #: 関連する円・円弧への非所有参照。
    circle: Ref[CircleArc] | None = None

    @property
    def length(self) -> float:
        """二端点の距離を求める。

        Returns:
            作図座標で表した長さ。
        """
        return abs(self.b().position - self.a().position)

    @property
    def center(self) -> Vec2:
        """二端点の中点を求める。

        Returns:
            端点の平均座標。
        """
        return (self.a().position + self.b().position) / 2


@dataclass(eq=False)
class DimensionLine(Shape):
    #: 基準となる端点または角への非所有参照。
    """二点の基準線から離して表示する寸法線。
    """
    a: Ref[Point]
    #: 他方の端点または角への非所有参照。
    b: Ref[Point]
    #: 寸法線を法線方向へ離す量。
    shift: Annotated[float, "state"] = 0.0
    #: 表示または保存する文字列。
    text: Annotated[str, "input"] = ""

    @at("created-by-dimension-tool")
    def initial_caption(self) -> bool:
        """寸法ツールが生成する初期TeXの条件を表す。

        Returns:
            文字表示が存在し、指定の初期TeXと一致すればTrue。
        """
        return (self.caption is not None and self.caption().is_tex
                and self.caption().text == r"\int \frac{1}{2}")

    @property
    def shifted_center(self) -> Vec2:
        """基準線の中点へ法線方向の離れ量を加える。

        Returns:
            寸法文字を置く中心座標。
        """
        return (self.a().position + self.b().position) / 2 + self.shift * unit(
            1j * (self.b().position - self.a().position)
        )


@dataclass(eq=False)
class MathTerm:
    """数式木の一つの項と係数・参照の宣言。

    式ノードの共有・親参照も弱参照。所有はSessionの一箇所だけ。
    """
    #: 対象を識別するID。
    id: Annotated[int, "state"]
    #: 数式ノードの種別。
    kind: Literal["ref", "number", "application", "string", "other"]
    #: 数式ノードの文字表記。
    spelling: Annotated[str, "state"] = ""
    #: 有理数係数の分子と分母。
    coefficient: Annotated[tuple[int, int], "value"] = (1, 1)
    #: 関数・演算子の項への非所有参照。
    function: Ref[MathTerm] | None = None
    #: 引数の項への非所有参照列。
    arguments: tuple[Ref[MathTerm], ...] = ()
    #: 親となる要素または項への非所有参照。
    parent: Ref[MathTerm] | None = None
    #: 描画色または数式の強調色。
    color: Annotated[str | None, "state"] = None


@dataclass(eq=False)
class TextBlock(Entity):
    #: 親となる要素または項への非所有参照。
    """通常文字とTeXの表示に共通する保存状態。
    """
    parent: Ref[Entity] | None = None
    #: 表示または保存する文字列。
    text: Annotated[str, "input"] = "Text"
    #: TeXとして描画する指定。
    is_tex: Annotated[bool, "input"] = False
    #: 基準からの文字配置のずれ。
    offset: Annotated[Vec2, "input-or-state"] = 0j
    #: 表示・非表示・灰色表示の状態。
    display: Annotated[Literal["shown", "hidden", "gray"], "state"] = "shown"

    @property
    def displayed_text(self) -> str:
        """空文字で図形に属する場合は親の名前、それ以外は保存文字列を選ぶ。

        Returns:
            実際に表示する文字列。
        """
        return (self.parent().name if self.text == "" and self.parent is not None
                and isinstance(self.parent(), Shape) else self.text)


@dataclass(eq=False)
class Statement(Shape):
    #: 成立の理由コード。
    """理由・直接対象・補助対象を持つ記述。
    """
    reason: Annotated[int, "state"] = 0
    #: 直接の対象への非所有参照列。
    selected: tuple[Ref[Entity], ...] = ()
    #: 理由で参照する補助対象の列。
    auxiliary: tuple[Ref[Entity], ...] = ()
    #: 数式として表示する入力文字列。
    math_text: Annotated[str, "input"] = ""


@dataclass(eq=False)
class ShapeEquation(Statement):
    #: 数式木の根への非所有参照。
    """図形由来の等式と文字表示との参照。
    """
    root: Ref[MathTerm]
    #: 対応する文字表示への非所有参照。
    text_block: Ref[TextBlock]
    # 元のShapeEquationの構成要素列挙はtext_blockを含めない。G5参照。


@dataclass(eq=False)
class Constraint(Statement):
    """適用境界に事後条件を要求する制約の共通型。
    """
    pass


@dataclass(eq=False)
class LengthConstraint(Constraint):
    #: 基準となる長さ記号への非所有参照。
    """最新端点を対象にする長さの制約。
    """
    first: Ref[LengthSymbol]
    #: 調整側の長さ記号への非所有参照。
    second: Ref[LengthSymbol]
    #: 座標または属性の変更対象への非所有参照。
    target: Ref[Point]

    @at("created")
    def target_choice(self) -> bool:
        """長さ制約の対象が生成時に選ぶ最新端点である条件を表す。

        Returns:
            選択規則と対象端点が一致すればTrue。
        """
        return self.target() is latest_point((self.first().a(), self.first().b(),
                                              self.second().a(), self.second().b()))

    @at("constraint-applied")
    def equation(self, before: Snapshot) -> bool:
        """長さ補正の契約で求める座標と対象端点の一致条件を表す。

        Args:
            before: 適用直前の値を参照する論理スナップショット。

        Returns:
            指定した境界で対応する等式が成立すればTrue。
        """
        return (self.target().position == length_adjustment(self, before))


@dataclass(eq=False)
class LineConstraint(Constraint):
    #: 方向を参照する基準線。
    """後に作られた二点の線を調整する方向制約。
    """
    base: Ref[Line]
    #: 方向を調整する二点の線への非所有参照。
    adjusted: Ref[LineByPoints]
    #: 垂直方向へ射影する指定。Falseなら平行方向。
    perpendicular: Annotated[bool, "state"] = False

    @at("created")
    def order_condition(self) -> bool:
        """方向を調整する線の方が基準線より後の依存順である条件を表す。

        Returns:
            基準線の順序が小さければTrue。
        """
        return self.base().order < self.adjusted().order

    @at("constraint-applied")
    def equation(self, before: Snapshot) -> bool:
        """方向補正の契約で求める座標と対象の後端の一致条件を表す。

        Args:
            before: 適用直前の値を参照する論理スナップショット。

        Returns:
            指定した境界で対応する等式が成立すればTrue。
        """
        return self.adjusted().b().position == line_adjustment(self, before)


@dataclass(eq=False)
class AngleConstraint(Constraint):
    #: 基準となる端点または角への非所有参照。
    """座標補正を伴わない等角登録の制約。
    """
    a: Ref[Angle]
    #: 他方の端点または角への非所有参照。
    b: Ref[Angle]
    #: 数式木の根への非所有参照。
    root: Ref[MathTerm] | None = None
    #: 対応する文字表示への非所有参照。
    text_block: Ref[TextBlock] | None = None
    # 座標の等式はない。登録と表示に関する契約だけを持つ。


@dataclass
class PropertyChange:
    #: 座標または属性の変更対象への非所有参照。
    """対象属性の変更前後を値として保持する記録。
    """
    target: Ref[Entity]
    #: 変更する属性の名前。
    attribute: str
    #: 変更前の値。
    old: Annotated[Scalar | Vec2, "value"]
    #: 変更後の値。
    new: Annotated[Scalar | Vec2, "value"]


@dataclass(eq=False)
class Motion(Entity):
    #: 値として所有する属性変更の一覧。
    """点の座標変更を補間するアニメーションの宣言。
    """
    changes: Annotated[list[PropertyChange], "owned"] = field(default_factory=list)

    @at("animation-assignment-before-update")
    def positions(self, rate: float) -> bool:
        """補間率に対応する点の座標の事後条件を表す。

        Args:
            rate: 変更前後を補間する比率。

        Returns:
            同じ対象の最後の変更について補間座標が一致すればTrue。
        """
        # 同一座標への複数変更の競合はG4。常時全件同時成立とはしない。
        return all(c.target().position == (1 - rate) * c.old + rate * c.new
                   for c in last_position_changes(self.changes))


@dataclass
class Relations:
    #: 点と線の登録済み所属。
    """座標上の真偽と区別して保持する登録済みの幾何関係。
    """
    on_lines: tuple[tuple[Ref[Point], Ref[Line]], ...] = ()
    #: 点と支持円の登録済み所属。
    on_circles: tuple[tuple[Ref[Point], Ref[CircleArc]], ...] = ()
    #: 中心点と円・円弧の登録済み対応。
    centers: tuple[tuple[Ref[Point], Ref[CircleArc]], ...] = ()
    #: 等長と登録した記号のグループ。
    equal_lengths: tuple[tuple[Ref[LengthSymbol], ...], ...] = ()
    #: 同半径と登録した曲線のグループ。
    equal_radii: tuple[tuple[Ref[CircleArc], ...], ...] = ()
    #: 同方向の各側と反対側との順序付きグループ。
    line_groups: tuple[tuple[tuple[Ref[Line], ...], tuple[Ref[Line], ...]], ...] = ()
    #: 角の同じ側と補角側との順序付きグループ。
    angle_groups: tuple[tuple[tuple[Ref[Angle], ...], tuple[Ref[Angle], ...]], ...] = ()
    #: 直角として登録した角。
    right_angles: tuple[Ref[Angle], ...] = ()
    #: 合同として登録した対応三角形。
    congruent: tuple[tuple[Ref[Triangle], ...], ...] = ()
    #: 相似として登録した対応三角形。
    similar: tuple[tuple[Ref[Triangle], ...], ...] = ()

    def on_line(self, point: Point, line: Line) -> bool:
        """点と線の所属登録を検索する。

        Args:
            point: 補正または照会する点。
            line: 所属を照会する線。

        Returns:
            同一の点と線の組が登録されていればTrue。
        """
        return any(p() is point and l() is line for p, l in self.on_lines)

    def on_circle(self, point: Point, circle: CircleArc) -> bool:
        """点と円・円弧の所属登録を検索する。

        Args:
            point: 補正または照会する点。
            circle: 所属を照会する円・円弧。

        Returns:
            同一の点と曲線の組が登録されていればTrue。
        """
        return any(p() is point and c() is circle for p, c in self.on_circles)

    def same_length(self, a: LengthSymbol, b: LengthSymbol) -> bool:
        """同一対象または登録済み等長グループによる一致を調べる。

        Args:
            a: 一方の比較・演算対象。
            b: 他方の比較・演算対象。

        Returns:
            同じ対象か、両者を含む登録グループがあればTrue。
        """
        return a is b or any(a in tuple(x() for x in g) and b in tuple(x() for x in g)
                             for g in self.equal_lengths)

    def same_radius(self, a: CircleArc, b: CircleArc) -> bool:
        """最初に所属する登録グループから同半径を調べる。

        Args:
            a: 一方の比較・演算対象。
            b: 他方の比較・演算対象。

        Returns:
            同じ対象か、最初の所属グループが同じならTrue。
        """
        return a is b or (first_group(self.equal_radii, a) is not None
                          and first_group(self.equal_radii, a) is first_group(self.equal_radii, b))

    def parallel(self, a: Line, b: Line) -> bool:
        """二線の最初の同方向グループの所属を調べる。

        Args:
            a: 一方の比較・演算対象。
            b: 他方の比較・演算対象。

        Returns:
            相手の線が同じ側のグループにあればTrue。
        """
        return b in tuple(x() for x in (first_group(
            tuple(side for pair in self.line_groups for side in pair), a
        ) or ()))

    def perpendicular(self, a: Line, b: Line) -> bool:
        """最初に見つかった二線グループの反対側を調べる。

        Args:
            a: 一方の比較・演算対象。
            b: 他方の比較・演算対象。

        Returns:
            相手の線が反対側にあればTrue。
        """
        return b in next((tuple(x() for x in pair[1 - i])
                          for pair in self.line_groups for i in (0, 1)
                          if a in tuple(x() for x in pair[i])), ())

    # 非正規化グループが重なる場合は先頭探索の意味が必要になる（G3）。
    def same_angle(self, a: Angle, b: Angle) -> bool:
        """直角印または最初の登録グループから等角を調べる。

        Args:
            a: 一方の比較・演算対象。
            b: 他方の比較・演算対象。

        Returns:
            ともに直角印か、検索先の同じ側にあればTrue。
        """
        return (a.mark == 0 and b.mark == 0) or first_angle_group_contains(self, a, b)


@dataclass(frozen=True)
class Operation:
    #: 保存する五種類の操作の識別子。
    """五種類の保存操作に必要な項目の宣言。
    """
    op: Literal["tool", "click", "enum", "property", "finish"]
    # 実際のJSONではopごとの項目だけが存在する。未使用欄をnullで保存しない。
    #: 図形またはツールの名前。
    name: str | None = None
    #: 保存する作図座標。
    position: Vec2 | None = None
    #: クリックした要素のID。
    shape_id: str | None = None
    #: 理由選択または属性設定の値。
    value: str | int | float | None = None
    #: 属性設定の対象ID。
    target_id: str | None = None


@dataclass
class UndoGroup:
    #: 順番を保持した操作列。
    """取り消す操作列・図形・関係記録のまとまり。
    """
    operations: Annotated[tuple[Operation, ...], "value"]
    #: 履歴対象への非所有参照列。
    shapes: tuple[Ref[Entity], ...]
    #: 取り消し単位に退避する関係記録の値。
    relation_log: Annotated[tuple[object, ...], "value"]


@dataclass
class View:
    #: Canvasまたは描画線の幅。単位はpx。
    """表示範囲と格子・編集・再生の設定。
    """
    width: Annotated[float, "input"] = 960.0
    #: Canvasの高さ。単位はpx。
    height: Annotated[float, "input"] = 480.0
    #: 表示する作図座標の左下。
    minimum: Annotated[Vec2, "state"]
    #: 表示する作図座標の右上。
    maximum: Annotated[Vec2, "state"]
    #: 座標軸を表示する指定。
    axis: Annotated[bool, "input"] = False
    #: 格子を表示する指定。
    grid: Annotated[bool, "input"] = False
    #: 格子へ吸着させる指定。
    snap: Annotated[bool, "input"] = False
    #: 小目盛りの間隔。
    sub_span: Annotated[Vec2 | None, "state"] = None
    #: 編集用の表示を許す指定。
    edit: Annotated[bool, "input"] = False
    #: 再生速度または停止状態。
    play_mode: Annotated[Literal["stop", "normal", "fastForward"], "state"] = "stop"

    @at("created")
    def initial_range(self) -> bool:
        """画面寸法から定める生成時の表示範囲の条件を表す。

        Returns:
            保存された上下限が初期範囲と一致すればTrue。
        """
        return (self.minimum == complex(-0.75 * self.width / 100, -self.height / 200)
                and self.maximum == complex(0.25 * self.width / 100, self.height / 200))

    def pixel(self, p: Vec2) -> Vec2:
        """作図座標をY軸が下向きの画面座標へ変換する。

        Args:
            p: 判定・変換・配置する点または座標。

        Returns:
            ピクセル単位の複素座標。
        """
        return complex(self.width * (p.real - self.minimum.real) / (self.maximum.real - self.minimum.real),
                       self.height * (self.maximum.imag - p.imag) / (self.maximum.imag - self.minimum.imag))


@dataclass
class Document:
    #: 作成順の履歴への非所有参照列。
    """一つの作図の履歴・関係・表示・途中入力の状態。
    """
    history: tuple[Ref[Entity], ...] = ()
    #: 順番を保持した操作列。
    operations: Annotated[tuple[Operation, ...], "value"] = ()
    #: 取り消したまとまりを所有する一覧。
    undo: Annotated[list[UndoGroup], "owned"] = field(default_factory=list)
    #: この作図が所有する登録済み幾何関係。
    relations: Annotated[Relations, "owned"] = field(default_factory=Relations)
    #: この作図が所有する表示設定。
    view: Annotated[View, "owned"] = field(default_factory=View)
    #: 選択中のツール名。
    current_tool: Annotated[str, "state"] = "SelectionTool"
    #: 入力途中の要素への非所有参照列。
    pending: tuple[Ref[Entity], ...] = ()
    #: 次に消費する再生操作の位置。
    replay_index: Annotated[int, "state"] = 0
    #: 再生開始位置。未指定ならNone。
    replay_start: Annotated[int | None, "state"] = None


@dataclass
class Session:
    """作図要素と数式ノードの所有先の候補。

    所有の候補。寿命の一致は未証明（G1）。historyや親図形は所有しない。
    """
    #: セッションが所有する作図状態。
    document: Annotated[Document, "owned"]
    #: 作図要素を一度ずつ所有する一覧。
    entities: Annotated[list[Entity], "owned"] = field(default_factory=list)
    #: 数式ノードを一度ずつ所有する一覧。
    terms: Annotated[list[MathTerm], "owned"] = field(default_factory=list)

    @at("always")
    def ownership(self) -> bool:
        """所有配列に同じ実体を重複して含めない条件を表す。

        Returns:
            要素・数式ノードの各配列に同一実体の重複がなければTrue。
        """
        return (len({id(e) for e in self.entities}) == len(self.entities)
                and len({id(t) for t in self.terms}) == len(self.terms))


# Snapshotは契約評価用の変更前の論理値。ランタイムへの追加機能ではない。
class Snapshot:
    """契約へ入る直前の値を参照する論理的な写像。
    """
    def value(self, target: object, attribute: str) -> object:
        """変更前の論理スナップショットから属性を参照する。

        Args:
            target: 属性を参照する対象。
            attribute: 対象の属性名。

        Returns:
            指定対象の契約へ入る直前の属性値。

        指定した生存対象の、契約に入る直前の値。対象へ書き込まない。
        """
        ...


def latest_point(points: tuple[Point, ...]) -> Point:
    """依存順と入力内の添字で最新の点を選ぶ。

    Args:
        points: 選択候補となる点の列。

    Returns:
        依存順が最大の点。同順では入力の後の点。
    """
    return max(enumerate(points), key=lambda pair: (pair[1].order, pair[0]))[1]


def length_adjustment(c: LengthConstraint, before: Snapshot) -> Vec2:
    """長さ制約による補正値の契約を参照する。

    Args:
        c: 対象の制約、または共通円の候補。
        before: 適用直前の値を参照する論理スナップショット。

    Returns:
        補正後に対象端点へ設定する座標。

    S2に対象端点がない場合とゼロ方向を含む、現行の選択結果。
    """
    return length_projection_value(c, before)


@contract(
    requires="beforeは適用直前。c.targetの選択は生成時に確定済み",
    ensures="S2の他端AがあればA+unit(P_before-A)*S1.length_before、なければP_before",
    changes=(),
    fails="弱参照切れ。ゼロ方向は0なので等長成立を保証しない",
)
def length_projection_value(c: LengthConstraint, before: Snapshot) -> Vec2:
    """長さ制約の対象端点へ設定する値の外部契約を宣言する。

    Args:
        c: 対象の制約、または共通円の候補。
        before: 適用直前の値を参照する論理スナップショット。

    Returns:
        契約の選択規則で決まる補正座標。
    """
    ...


@contract(
    requires="adjustedは二点の線、base.order<adjusted.order",
    ensures="A_before+e*(e・(B_before-A_before))。垂直ならeを90度回転",
    changes=(),
    fails="弱参照切れ。eの単位性や補正後の非ゼロ長は保証しない",
)
def line_adjustment(c: LineConstraint, before: Snapshot) -> Vec2:
    """平行・垂直制約で線の後端へ設定する値の外部契約を宣言する。

    Args:
        c: 対象の制約、または共通円の候補。
        before: 適用直前の値を参照する論理スナップショット。

    Returns:
        変更前の座標と指定方向による射影座標。
    """
    ...


# 以下の候補条件は探索アルゴリズムではない。登録済みの証拠を引数で与える。
# G3の順序依存を持つ検索では「証拠が存在する」と「現行検索が成功する」を区別。
@dataclass(frozen=True)
class TriangleEvidence:
    #: 辺iから次の頂点への辺の等長証拠。
    """合同・相似の候補判定に渡す既知の辺角関係。
    """
    equal_sides: Annotated[tuple[bool, bool, bool], "derived-evidence"]
    #: 頂点iの角の等角証拠。
    equal_vertices: Annotated[tuple[bool, bool, bool], "derived-evidence"]
    # equal_sides[i]はi→i+1、equal_vertices[i]は頂点iの既存角の相等。

    @property
    def congruence_reason(self) -> int | None:
        """既知の三辺・二辺夾角・一辺両端角から合同理由を選ぶ。

        Returns:
            成立する理由のコード1・2・3。成立しなければNone。
        """
        return (1 if sum(self.equal_sides) == 3 else
                2 if sum(self.equal_sides) == 2 and any(
                    not self.equal_sides[i] and self.equal_vertices[(i + 2) % 3]
                    for i in range(3)) else
                3 if sum(self.equal_sides) == 1 and any(
                    self.equal_sides[i] and self.equal_vertices[i]
                    and self.equal_vertices[(i + 1) % 3] for i in range(3)) else None)

    @property
    def similarity_allowed(self) -> bool:
        """既知の等角の組がちょうど二組であるか調べる。

        Returns:
            等角の組数が2ならTrue。3組は受理しない。
        """
        # 3組の等角を受け入れるようには改良しない。
        return sum(self.equal_vertices) == 2


def equal_radius_candidate(a: LengthSymbol, b: LengthSymbol, r: Relations) -> bool:
    """二長さ記号が参照する円の同半径登録を調べる。

    Args:
        a: 一方の比較・演算対象。
        b: 他方の比較・演算対象。
        r: 照会する登録済みの幾何関係。

    Returns:
        両方に円参照があり、同半径として照会できればTrue。
    """
    return (a.circle is not None and b.circle is not None
            and r.same_radius(a.circle(), b.circle()))


def registered_length_candidate(a: LengthSymbol, b: LengthSymbol, r: Relations) -> bool:
    """手動理由で使う最初の等長登録グループを調べる。

    Args:
        a: 一方の比較・演算対象。
        b: 他方の比較・演算対象。
        r: 照会する登録済みの幾何関係。

    Returns:
        最初の所属グループが相手も含むならTrue。

    手動理由108は一般のsame_length照会と異なり、同一対象でも登録が必要。
    """
    return b in tuple(x() for x in (first_group(r.equal_lengths, a) or ()))


def common_circle_candidate(a: LengthSymbol, b: LengthSymbol, c: CircleArc, r: Relations) -> bool:
    """共通端が円の中心であり残る両端が円上に登録済みか調べる。

    Args:
        a: 一方の比較・演算対象。
        b: 他方の比較・演算対象。
        c: 対象の制約、または共通円の候補。
        r: 照会する登録済みの幾何関係。

    Returns:
        条件を満たす共通端の組があればTrue。
    """
    return any(c.center() is common and r.on_circle(other_a, c) and r.on_circle(other_b, c)
               for common, other_a, other_b in shared_end_candidates(a, b))


def shared_end_candidates(a: LengthSymbol, b: LengthSymbol) -> tuple[tuple[Point, Point, Point], ...]:
    """二長さ記号が共有する端点と残る端点を列挙する。

    Args:
        a: 一方の比較・演算対象。
        b: 他方の比較・演算対象。

    Returns:
        共通端・第一記号の他端・第二記号の他端の組の列。
    """
    return tuple((p, other_a, other_b)
                 for p, other_a in ((a.a(), a.b()), (a.b(), a.a()))
                 for q, other_b in ((b.a(), b.b()), (b.b(), b.a())) if p is q)


@contract(
    requires="a,bが生存。順序付きの角グループをそのまま渡す",
    ensures="aを含む最初の側があればその側がbを含むか、なければFalse",
    changes=(),
    fails="弱参照切れ。a==bでも登録なしならFalseとなり得る",
)
def first_angle_group_contains(relations: Relations, a: Angle, b: Angle) -> bool:
    """最初に所属する角グループの同じ側に相手があるか調べる。

    Args:
        relations: 照会する登録済みの幾何関係。
        a: 一方の比較・演算対象。
        b: 他方の比較・演算対象。

    Returns:
        最初の側に相手が含まれればTrue。
    """
    return b in tuple(x() for x in (first_group(
        tuple(side for pair in relations.angle_groups for side in pair), a
    ) or ()))


def first_group(groups: tuple[tuple[Ref[Entity], ...], ...], entity: Entity) -> tuple[Ref[Entity], ...] | None:
    """順序付きグループ列から最初の所属先を探す。

    Args:
        groups: 順序を保持した所属グループの列。
        entity: 所属を探す対象。

    Returns:
        最初に対象を含むグループ。なければNone。

    順序付き集合族の最初の所属先。通常の集合の存在量化へ変えない。
    """
    return next((group for group in groups if any(x() is entity for x in group)), None)


@contract(
    requires="生存する二線",
    ensures="一意で有限な交点の場合はA+u*eA=B+v*eBの位置。線分・半直線の端で除外しない",
    changes=(),
    fails="特異時のconsole.assertと非有限演算を忠実に再現する契約はG6",
)
def line_intersection(a: Line, b: Line) -> Vec2:
    """二つの支持直線の交点を求める外部契約を宣言する。

    Args:
        a: 一方の比較・演算対象。
        b: 他方の比較・演算対象。

    Returns:
        一意で有限な場合の交点座標。
    """
    ...


@contract(
    requires="線と円弧、または円弧二つ。円弧の角度範囲を事前条件にしない",
    ensures="線なら足±方向*sqrt(r*r-h*h)。二円ならC1+t*e±sqrt(r1*r1-t*t)*1j*e。正符号が先",
    changes=(),
    fails="線と円でh>r、二円でh2<0は現行エラー。中心一致等の非有限演算はG6",
)
def support_intersections(a: Line | CircleArc, b: CircleArc) -> tuple[Vec2, Vec2]:
    """円弧の角度範囲で切らない二交点の外部契約を宣言する。

    Args:
        a: 一方の比較・演算対象。
        b: 他方の比較・演算対象。

    Returns:
        正符号の解、負符号の解の順の二座標。

    二円のe=unit(C2-C1)、t=(r1²-r2²+|C2-C1|²)/(2|C2-C1|)。接点も二値。
    """
    ...


@contract(
    requires="順序を持つ変更一覧",
    ensures="Point.positionを対象とする変更だけを残し、同一対象について最後の変更を採用。入力の順序・値を変更しない",
    changes=(),
    fails="存在しない対象。復帰時のreverseによる一覧反転はこの関数では行わない",
)
def last_position_changes(changes: list[PropertyChange]) -> tuple[PropertyChange, ...]:
    """同じ点の最後の座標変更だけを採用する外部契約を宣言する。

    Args:
        changes: 順序付きの属性変更の一覧。

    Returns:
        Point.positionを対象とした最後の変更の列。
    """
    ...


# 作図入力は宣言データ。文字列は型・受理条件・完了条件を説明する有限の表であり、
# 解釈器やイベントハンドラを実装したものではない。未形式化の入力順序はG5。
@dataclass(frozen=True)
class ToolSpec:
    #: 図形またはツールの名前。
    """入力・完了条件・結果を有限の表で示すツール宣言。
    """
    name: str
    #: 要求する入力の種類と順番の説明。
    inputs: tuple[str, ...]
    #: 入力完了とする条件の説明。
    completed: str
    #: 作成または更新する結果の説明。
    result: str
    #: 編集モードだけで提供する指定。
    edit_only: bool = False


#: 現行ツールの受理入力・完了条件・結果の宣言表。
TOOLS = (
    ToolSpec("SelectionTool", ("近傍図形または空白",), "クリック/ドラッグ", "選択・点移動・空白のパン"),
    ToolSpec("PointBuilder", ("空白/線/円",), "1指定", "Point。円弧単独は受理しない"),
    ToolSpec("IntersectionBuilder", ("線/円弧", "線/円弧"), "2指定", "LineIntersectionまたはPairIntersection"),
    ToolSpec("LineSegmentBuilder", ("点入力", "点入力"), "2指定", "LineByPoints(kind=3)"),
    ToolSpec("PolygonBuilder", ("点入力の列",), "3頂点以上で始点を再指定", "Polygon。共通線は再利用"),
    ToolSpec("PerpendicularLineBuilder", ("既存点", "既存線"), "所属登録あり", "PerpendicularLine"),
    ToolSpec("ParallelLineBuilder", ("既存点", "既存線"), "両方そろう。順不同", "ParallelLine"),
    ToolSpec("CircleByPointBuilder", ("中心の点入力", "円周の点入力"), "2指定", "CircleByPoint"),
    ToolSpec("CircleByRadiusBuilder", ("中心の点入力", "既存長さ記号"), "2指定", "CircleByRadius"),
    ToolSpec("ArcByPointBuilder", ("中心の点入力", "始点入力", "終点入力"), "3指定", "ArcByPoint"),
    ToolSpec("ArcByRadiusBuilder", ("中心", "長さ記号/円弧", "始方向", "終方向"), "半径元と中心と二方向", "ArcByRadius"),
    ToolSpec("AngleBuilder", ("共通点を持つ二線とクリック側",), "2指定", "Angle。既知の垂直ならmark=0"),
    ToolSpec("LengthSymbolBuilder", ("二点の線または二つの点入力",), "線1指定で追加・完了通知なし/点2指定で完了", "LengthSymbol"),
    ToolSpec("TriangleCongruenceBuilder", ("既存点3個", "既存点3個"), "6指定", "合同理由1/2/3、または結果なし"),
    ToolSpec("TriangleSimilarityBuilder", ("既存点3個", "既存点3個"), "6指定", "相似理由701、または結果なし"),
    ToolSpec("LengthEqualityBuilder", ("理由", "二長さ記号", "必要な補助要素"), "理由の条件成立", "等長の記述"),
    ToolSpec("AngleEqualityBuilder", ("理由", "二角", "必要な補助要素"), "理由の条件成立", "等角の記述"),
    ToolSpec("EqualityConstraintBuilder", ("二長さ記号または二角",), "同種2指定", "LengthConstraint/AngleConstraint"),
    ToolSpec("ParallelConstraintBuilder", ("二線",), "後の線が二点の線", "LineConstraint(perpendicular=False)"),
    ToolSpec("PerpendicularConstraintBuilder", ("二線",), "後の線が二点の線", "LineConstraint(perpendicular=True)"),
    ToolSpec("ShapeEquationBuilder", ("理由", "名前付き角または既存頂点"), "Enter/必要数", "図形由来の等式"),
    ToolSpec("TextBlockBuilder", ("位置",), "1指定", "TextBlock(text='Text')"),
    ToolSpec("RangeTool", ("矩形",), "ドラッグ終端", "境界を含む点だけの集合", True),
    ToolSpec("EllipseBuilder", ("中心", "軸上の点", "第三位置"), "3指定", "Ellipse", True),
    ToolSpec("DimensionLineBuilder", ("既存点", "既存点", "離れ位置"), "3指定", "DimensionLine+初期TeX", True),
    ToolSpec("StatementBuilder", ("対象指定とCtrl集合指定",), "逐次追加", "一般の記述。空欄からの表示に失敗経路", True),
    ToolSpec("MotionBuilder", ("点ドラッグ/属性編集",), "ツール選択で生成", "Motion", True),
)


# 理由コードは現在の保存値を維持する。空欄/不使用は生成機能を増やさない。
#: 保存形式で使う既存の理由コードと用途。
REASONS = {
    "length": {101: "radii", 102: "common-circle", 105: "congruent",
               108: "registered-equality"},
    "angle": {204: "congruent", 206: "similar"},
    "shape-equation": {51: "angle-chain=pi", 52: "outer=sum-inner", 53: "unimplemented-length-sum",
                       54: "triangle-sum=pi", 55: "quadrilateral-sum=2*pi", 56: "exterior-angle"},
}


@dataclass(frozen=True)
class AngleEquationEvidence:
    #: 式に使う角の名前の列。
    """図形由来の角の等式を受理するための構造的な証拠。
    """
    names: tuple[str, ...]
    #: 角列の方向と連結が対応する証拠。
    chain_connected: Annotated[bool, "derived-evidence"]
    #: 角列の両端の向きが逆になる証拠。
    end_rays_opposite: Annotated[bool, "derived-evidence"]
    #: 全体角と部分角列の両端が対応する証拠。
    outer_matches_ends: Annotated[bool, "derived-evidence"]
    #: 内角を対応付けた多角形の頂点数。
    polygon_vertex_count: Annotated[int | None, "derived-evidence"]
    #: 外角と対する二角の構成が対応する証拠。
    exterior_matches: Annotated[bool, "derived-evidence"]

    def accepts(self, reason: int) -> bool:
        """角の名前と選択理由に対応する構造的条件を調べる。

        Args:
            reason: 選択した等式の理由コード。

        Returns:
            名前が揃い、対応する角列・頂点数・外角条件を満たせばTrue。
        """
        return (all(self.names) and
                ((reason == 51 and self.chain_connected and self.end_rays_opposite)
                 or (reason == 52 and len(self.names) >= 3 and self.chain_connected and self.outer_matches_ends)
                 or (reason == 54 and self.polygon_vertex_count == len(self.names) == 3)
                 or (reason == 55 and self.polygon_vertex_count == len(self.names) == 4)
                 or (reason == 56 and len(self.names) == 3 and self.exterior_matches)))


# GUIとの境界は入力と出力の関係だけを記す。描画命令の列ではない。
@dataclass(frozen=True)
class Primitive:
    #: 線種・長さ印・数式ノード・描画要素の種類。
    """GUI境界へ渡す描画の入力値。
    """
    kind: Literal["disk", "circle", "line", "arc", "ellipse", "polygon", "text"]
    #: 描画に使う座標の列。
    positions: tuple[Vec2, ...]
    #: 半径・角度など種類固有の数値列。
    numbers: tuple[float, ...] = ()
    #: 描画色または数式の強調色。
    color: str = FOREGROUND
    #: Canvasまたは描画線の幅。単位はpx。
    width: float = 3.0
    #: 内部を塗りつぶす指定。
    fill: bool = False
    #: 表示または保存する文字列。
    text: str = ""


#: 強調モードと描画色の対応。
MODE_COLORS = {"depend": "blue",
               "target": "red", "target1": "orange", "target2": "magenta"}
#: 近傍図形を探す型の優先順位。
HIT_PRIORITY = (Point, LengthSymbol, Angle, Line, CircleArc)
#: 属性編集での範囲・対象・未記録経路の境界。
PROPERTY_RULES = {
    "interval": (0.0, 10000.0, 0.1),
    "lengthKind": (0, 3, 1),
    "other-number": (-100.0, 100.0, 0.1),
    "lineKind": (0, 1, 2, 3),
    "angleMark": (0, 1, 2, 3, 4),
    "play-mode-properties": ("name", "reason", "selectedShapes", "auxiliaryShapes"),
    "unrecorded": ("image-selection", "boolean", "textarea", "caption-drag", "direct-term-move", "color"),
    "color-change-applied": False,
    "coordinate-input": False,
    "delete-button-connected": False,
}


def geometry_visible(shape: Shape, view: View) -> bool:
    """保存された可視性と編集停止中の補助表示を判定する。

    Args:
        shape: 可視性を判定する図形。
        view: 表示範囲と編集・再生の設定。

    Returns:
        表示対象に含める場合はTrue。
    """
    return shape.visible or (view.edit and view.play_mode == "stop")


def snapped(p: Vec2, span: Vec2 | None) -> Vec2:
    """格子間隔があればJavaScriptの丸め規則で吸着位置を求める。

    Args:
        p: 判定・変換・配置する点または座標。
        span: 格子の間隔。Noneなら吸着させない。

    Returns:
        丸めた座標。間隔がなければ元の座標。
    """
    # Pythonの銀行丸めでなくJavaScriptのMath.roundを使う契約。
    return p if span is None else complex(js_round(p.real / span.real) * span.real,
                                         js_round(p.imag / span.imag) * span.imag)


@contract(
    requires="有限のv",
    ensures="結果nは整数で n-0.5<=v<n+0.5。負のゼロの符号の完全再現はG6",
    changes=(),
    fails="非有限の入力の忠実な数値契約はG6",
)
def js_round(v: float) -> int:
    """JavaScriptのMath.round相当の丸めの外部契約を宣言する。

    Args:
        v: 入力ベクトルまたは丸める数値。

    Returns:
        指定された半開区間の条件に対応する整数。
    """
    ...


def wheel_range(view: View, p: Vec2, delta: float) -> tuple[Vec2, Vec2]:
    """ポインターを基準にホイール量で表示範囲を拡大・縮小する。

    Args:
        view: 表示範囲と編集・再生の設定。
        p: 判定・変換・配置する点または座標。
        delta: ホイール入力の変化量。

    Returns:
        新しい表示範囲の下限と上限。
    """
    return (view.minimum - (p - view.minimum) * (0.002 * delta),
            view.maximum + (view.maximum - p) * (0.002 * delta))


#: 未形式化の事項と現行実装との対応の限界。
UNRESOLVED = {
    "G1": "所有と寿命：共有グラフは表現可能だが、GC・undo・全消去の回収時点は未定",
    "G2": "更新の時点：常時計算への置換では欠けた依存・複数回補正・保存方向を再現できない",
    "G3": "探索と関係群：先頭探索・重複群・登録中の例外と部分変更を存在命題だけで再現できない",
    "G4": "競合・履歴：複数制約の適用順、undoの部分変更、Motion復帰の一覧反転",
    "G5": "GUI入力履歴：ツールの途中状態とエラー時の全遷移は未形式化",
    "G6": "数値：JSのNaN/Infinity/符号付きゼロとPythonの例外の差",
    "G7": "画面・音声：DOMレイアウト、当たり判定の異常系、音声境界の完全一致",
    "G8": "数式：既存構文・簡約・部分選択の同一性の完全な論理仕様は未抽出",
}


# 共通ライブラリの外部仕様。requires/ensures/changes/failsは契約の四欄。
# 日本語の欄は未機械化の契約であり、証明済みの公理としては使用しない。
@contract(
    requires="p,ownerは生存。線/円弧の所属を付ける生成またはドラッグの要求",
    ensures="線ならprojected(candidate,A,e)、円弧ならradial(candidate,C,r)の座標。支持図形の範囲で切らない",
    changes=("p.position", "ArcByRadius.start-or-end-if-applicable", "caption-placement", "changed-flags"),
    fails="弱参照切れ。複数所属ならドラッグの側がこの操作を要求しない",
)
def place_on_support(p: Point, owner: Line | CircleArc, candidate: Vec2) -> None:
    """支持図形上への位置設定の外部契約を宣言する。

    Args:
        p: 判定・変換・配置する点または座標。
        owner: 配置先の支持直線または支持円。
        candidate: 補正前の候補座標。

    不変: 他の点の座標、所有関係、履歴。順序付き再補正との合成はG2/G4。
    """
    ...


@contract(
    requires="同一Session内の生存対象。requestedは登録する関係の種類",
    ensures="登録事実と印/名前の変更は記述文書のR1。数学的真偽を新たに判定しない",
    changes=("Document.relations", "relation-log", "selected-marks-and-names", "used-reasons"),
    fails="別々の既存等角群/平行群への登録は失敗し得る。途中変更の巻戻しは保証しない",
)
def register_conclusion(document: Document, requested: Statement | Constraint) -> None:
    """結論を関係と印へ登録する外部契約を宣言する。

    Args:
        document: 変更対象の作図状態。
        requested: 登録する記述または制約。

    不変: 点の座標。座標補正の契約と同時に一つの操作として実装したとはしない。G3。
    """
    ...


@contract(
    requires="入力文字列。math_parserは既存parserの受理構文",
    ensures="受理時に入力と同じ式構造/係数を表すroot。全ノードはSession.termsが一度だけ所有する",
    changes=("Session.terms", "term-id-counter"),
    fails="既存構文に対する構文エラー。同じ数式を任意の新構文で受理する機能は追加しない",
)
def parse_expression(session: Session, text: str) -> Ref[MathTerm]:
    """既存構文を使う数式解析の外部契約を宣言する。

    Args:
        session: 数式ノードを所有するセッション。
        text: 入力・表示・発話する文字列。

    Returns:
        Sessionが所有する解析結果の根への弱参照。

    不変: 幾何、操作記録。受理言語の完全定義はG8。
    """
    ...


@contract(
    requires="根付き数式の生存ノード。sourceは変更前の式",
    ensures="別ノードによる構造的に同じ式。parent/childrenはコピー内で対応し、元と共有しない",
    changes=("Session.terms", "term-id-counter"),
    fails="弱参照切れ、既存の式の親子構造の不整合",
)
def copy_expression(session: Session, source: MathTerm) -> Ref[MathTerm]:
    """数式木の独立した複製の外部契約を宣言する。

    Args:
        session: 数式ノードを所有するセッション。
        source: 複製元の数式ノード。

    Returns:
        新しい複製の根への弱参照。

    不変: 元の式、図形、操作記録。値の一致とノードの同一性は別。
    """
    ...


@contract(
    requires="既存の式構造が正しいroot",
    ensures="既存簡約の範囲で、定数係数、入れ子加算、共通定数因子、同類項、分数を整理した式",
    changes=("target-formula", "target-highlighting", "new-terms"),
    fails="構造不正、演算での例外。全ての数学的等価式を同じ標準形にする保証はない",
)
def simplify_expression(session: Session, root: MathTerm) -> Ref[MathTerm]:
    """既存の数式簡約の範囲を示す外部契約を宣言する。

    Args:
        session: 数式ノードを所有するセッション。
        root: 簡約する数式木の根。

    Returns:
        簡約後の根への弱参照。

    不変: 無関係な式・幾何。完全な書換え仕様と証明はG8。
    """
    ...


@contract(
    requires="operationsは現在の順序付き操作列",
    ensures="version=3,operationsのJSON。各op固有項目だけを出力し、clickの座標はJSのtoFixed(2)相当",
    changes=(),
    fails="保存対象に別形式を混在させない。特殊数値の表現はG6",
)
def encode_operations(operations: tuple[Operation, ...]) -> str:
    """現在の操作列を保存する外部契約を宣言する。

    Args:
        operations: 現在の順序付き操作列。

    Returns:
        version 3の操作JSON文字列。

    不変: 全アプリ状態。JSONの字下げは4スペース。図形スナップショットは含めない。
    """
    ...


@contract(
    requires="JSONから得たデータ。内部に正しいopがあることは前提にしない",
    ensures="外形検査通過後に作図を消去し、既知の5種のopを順序通り返す。version省略/有限数値>=3を受理",
    changes=("current-canvas-and-index", "history", "operations", "relations", "text-base", "visible-text",
             "widget-id-counter", "class-counters", "operation-id-counter"),
    fails="旧形式/不正外形は消去前に失敗。未知opは消去後に失敗。原状回復しない",
)
def decode_operations(document: Document, json_value: object) -> tuple[Operation, ...]:
    """操作JSONの検査と消去後の復元の外部契約を宣言する。

    Args:
        document: 変更対象の作図状態。
        json_value: JSONから得た未検査の値。

    Returns:
        復元した五種類の操作の列。

    不変: Document.undoを空にする保証はない。各opの全フィールドを検査する保証もない。
    """
    ...


@contract(
    requires="同一対象の同一属性の記録と操作列が識別可能",
    ensures="最初の既存property記録があればそのvalueだけ変更。なければ末尾に一件追加",
    changes=("Document.operations",),
    fails="記録対象の属性による。複数選択は先頭対象のidだけを記録",
)
def record_input_property(document: Document, target_id: str, attribute: str,
                          value: str | float | int) -> None:
    """入力属性の最初の記録を更新する外部契約を宣言する。

    Args:
        document: 変更対象の作図状態。
        target_id: 属性を変更する対象のID。
        attribute: 対象の属性名。
        value: 記録する文字列または数値。

    不変: 他の操作の順序。プロパティの実適用はこの契約に含めない。
    """
    ...


@contract(
    requires="有限の画面寸法と正常な表示範囲。primitivesは表示対象だけを含む",
    ensures="線/円/円弧/楕円/多角形/文字の外観を指定座標・色・線幅・塗りで表す。入力レコードを変更しない",
    changes=("canvas-pixels", "DOM-text-placement-if-requested"),
    fails="ブラウザー資源喪失、描画APIの不正半径等。非有限入力を新規に修正しない",
)
def render_primitives(view: View, primitives: tuple[Primitive, ...]) -> None:
    """描画入力値と画面出力との外部契約を宣言する。

    Args:
        view: 表示範囲と編集・再生の設定。
        primitives: 画面へ出力する描画入力値の列。

    不変: 全ての作図・関係・操作記録。ピクセル完全一致の仕様はG7。
    """
    ...


@contract(
    requires="DOMの文字表示とフォントを指定できる環境",
    ensures="文字の幅/高さ/選択可能な項の矩形をピクセル単位で返す。TeXと通常文字を区別する",
    changes=("measurement-DOM-only",),
    fails="TeX構文エラー、フォント/DOM未準備。環境間で同一寸法は保証しない",
)
def measure_text(text: str, is_tex: bool) -> tuple[float, float]:
    """通常文字・TeXの寸法測定の外部契約を宣言する。

    Args:
        text: 入力・表示・発話する文字列。
        is_tex: TeXとして測定する場合はTrue。

    Returns:
        ピクセル単位の幅と高さ。

    不変: 数式の構造、図形の座標。項IDとDOMの対応の完全仕様はG7/G8。
    """
    ...


@contract(
    requires="ブラウザー音声機能を利用できること。textは翻訳後の説明文",
    ensures="字幕にtextを表示し、muteでなければ発話要求。完了または取消を結果として区別する",
    changes=("speech-queue", "subtitle", "presentation-highlighting"),
    fails="音声機能/音声が利用不能。音声境界通知の精度、発音、実時間は保証しない",
)
def narrate(text: str, mute: bool, language: str) -> Literal["finished", "cancelled", "failed"]:
    """字幕と音声要求の外部契約を宣言する。

    Args:
        text: 入力・表示・発話する文字列。
        mute: 音声要求を行わない場合はTrue。
        language: 発話する言語。

    Returns:
        終了・取消・失敗のいずれかを示す文字列。

    不変: 図形座標・論理関係。sourceのUI接続による全順序の再現はG5/G7。
    """
    ...


@contract(
    requires="有限の待ち時間。modeは呼出時の再生状態",
    ensures="通常は指定待ち、早送りは共通sleepの1ms相当。実時間の厳密一致は保証しない",
    changes=("clock-and-presentation-progress",),
    fails="環境終了。停止で全ての待ちを即座に取り消す保証はない",
)
def presentation_wait(milliseconds: float, mode: str) -> None:
    """再生モードに応じた待機の外部契約を宣言する。

    Args:
        milliseconds: 待機時間。単位はms。
        mode: 呼出時の再生モード。
    """
    ...


# 不成立/未接続を完成した機能にしないための境界宣言。
#: 未対応・未接続の経路。完成した機能の宣言として扱わない。
UNAVAILABLE_PATHS = {
    "shape-equation-53": "例外",
    "color-application": "入力部品だけ。変更通知の接続なし",
    "individual-delete": "処理はあるがボタンの接続なし",
    "save-motion-changes": "変更一覧を保存する専用操作なし",
    "complete-replay-resume": "停止後に未消費操作を保持して続行する一時停止ではない",
}
